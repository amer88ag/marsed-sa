"use strict";
// Flight radar review (2026-12-05): proxy status mapping, schema checks, freshness, error wording,
// and the page keeping the place list, map and request on the same place.
// Browser behaviour was also checked in Chromium with a controlled fake source (not on a real phone).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const A = require("../src/providers/aviation/adsb-v2/adapter.js");
const F = require("../src/services/aviation/flight-radar.js");

const proxySrc = fs.readFileSync("api/flight-radar.js", "utf8");
function handlerWith(fetchImpl) {
  const sandbox = { module: { exports: null }, fetch: fetchImpl, AbortSignal, Number, String, Object };
  vm.runInNewContext(proxySrc.replace("export default async function handler", "module.exports = async function handler"), sandbox, { timeout: 1000 });
  return sandbox.module.exports;
}
function res() { return { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; } }; }
const q = { provider: "adsbfi", lat: "24.7", lon: "46.7", radius: "54" };

test("proxy: a provider 403/401/404 becomes 502 so the browser tries the next provider; 429 stays 429", async () => {
  for (const code of [401, 403, 404, 500]) {
    const r = res(); await handlerWith(async () => ({ ok: false, status: code, headers: { get: () => null } }))({ method: "GET", query: q }, r);
    assert.equal(r.statusCode, 502, String(code)); assert.equal(r.body.provider_status, code);
  }
  const r = res(); await handlerWith(async () => ({ ok: false, status: 429, headers: { get: k => (k === "Retry-After" ? "60" : null) } }))({ method: "GET", query: q }, r);
  assert.equal(r.statusCode, 429); assert.equal(r.headers["Retry-After"], "60");
});

test("proxy: a non-JSON provider body is an explicit invalid payload, not a crash", async () => {
  const r = res(); await handlerWith(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => { throw new SyntaxError("html"); } }))({ method: "GET", query: q }, r);
  assert.equal(r.statusCode, 502); assert.equal(r.body.error, "invalid_provider_payload");
});

test("schema: implausible altitude/speed/track/distance are dropped (null), never replaced by guesses", () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  const r = A.normalize({ now, ac: [{ hex: "aa", lat: 24.8, lon: 46.7, alt_baro: 9e9, gs: -20, track: 400, dst: 9999, seen_pos: 3 }] }, "adsbfi");
  const a = r.aircraft[0];
  assert.equal(a.altitude_ft, null); assert.equal(a.altitude_m, null); assert.equal(a.speed_kmh, null); assert.equal(a.track_deg, null); assert.equal(a.distance_km, null);
  assert.equal(a.lat, 24.8, "position itself kept");
  assert.deepEqual(F.estimatePosition(a, 30), { lat: 24.8, lon: 46.7, estimated: false }, "no speed/track → no dead reckoning");
});

test("schema: positions older than 2 minutes are counted but not drawn as current traffic", () => {
  const r = A.normalize({ now: 1, ac: [{ hex: "a1", lat: 24, lon: 46, seen_pos: 5 }, { hex: "a2", lat: 24, lon: 46, seen_pos: 600 }, { hex: "a3", lastPosition: { lat: 24, lon: 46, seen_pos: 3600 } }] }, "adsbfi");
  assert.deepEqual(r.aircraft.map(a => a.hex), ["a1"]);
  assert.equal(r.skipped_old_position, 2);
  assert.equal(A.MAX_POSITION_AGE_S, 120);
});

test("schema: real adsb.fi v3 shape (ac/msg/now/total/ctime/ptime) is accepted; an empty list is valid", () => {
  const r = A.normalize({ ac: [], msg: "No error", now: 1796427912001, total: 0, ctime: 1796427912001, ptime: 0 }, "adsbfi");
  assert.equal(r.aircraft.length, 0); assert.equal(r.total_reported, 0); assert.ok(r.generated_at);
});

test("freshness: live < 90 s ≤ stale < 10 min ≤ expired, including the provider's own snapshot lag", () => {
  const t = Date.parse("2026-12-05T00:00:00Z");
  assert.equal(F.freshness(NaN, null, t).level, "none");
  assert.equal(F.freshness(t, new Date(t - 2000).toISOString(), t + 10000).level, "live");
  assert.equal(F.freshness(t, new Date(t - 2000).toISOString(), t + 100000).level, "stale");
  assert.equal(F.freshness(t, new Date(t - 2000).toISOString(), t + 700000).level, "expired");
  // fetched just now but the provider's snapshot itself is 5 minutes old → not live
  const f = F.freshness(t, new Date(t - 300000).toISOString(), t + 1000);
  assert.equal(f.level, "stale"); assert.equal(f.snapshotLagSec, 300);
  assert.equal(F.freshness(t, null, t + 1000).generatedKnown, false);
});

test("error wording names each provider and what happened", () => {
  const txt = F.describeErrors([{ provider: "adsbfi", kind: "timeout" }, { provider: "adsblol", kind: "http", status: 429 }, { provider: "airplaneslive", kind: "http", status: 502 }, { provider: "adsbfi", kind: "json" }, { provider: "adsbfi", kind: "http", status: 404 }]);
  assert.match(txt, /adsb\.fi: لم يستجب في الوقت المحدد/); assert.match(txt, /ADSB\.lol: تجاوز حد الطلبات \(429\)/);
  assert.match(txt, /airplanes\.live: المصدر رفض الطلب أو تعطل \(502\)/); assert.match(txt, /رد ببيانات غير صالحة/); assert.match(txt, /غير موجودة على هذا النشر \(404\)/);
  assert.equal(F.describeErrors(null), "");
});

test("service: Riyadh, Abha and Jeddah each query their own coordinates", async () => {
  const cities = { riyadh: [24.7136, 46.6753], abha: [18.2164, 42.5053], jeddah: [21.4858, 39.1925] };
  for (const [name, [lat, lon]] of Object.entries(cities)) {
    let url = "";
    await F.fetchAround(lat, lon, 54, { fetch: async u => { url = u; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ac: [], now: Date.now() }) }; } });
    assert.match(url, new RegExp("lat=" + lat + "&lon=" + lon + "&radius=54"), name);
  }
});

test("page: list, map and request stay on one place; stale/expired data is labelled or hidden; links say they are external", () => {
  const h = fs.readFileSync("flights/index.html", "utf8");
  assert.match(h, /<select id="place" autocomplete="off">/);
  assert.match(h, /\$\("place"\)\.value=key;/, "moveTo always updates the list");
  assert.match(h, /"موقعك \(مقرّب إلى 0\.1°\)","here"\)/, "current location gets its own list entry");
  assert.match(h, /addEventListener\("pageshow"/, "history restore re-syncs");
  assert.match(h, /fr\.level==="expired"\?\[\]:visible\(\)/, "expired data draws no aircraft");
  assert.match(h, /elapsed=fr\.level==="live"&&!lastFail\?/, "no dead reckoning on stale data");
  assert.match(h, /آخر تحديث ناجح /); assert.match(h, /عمر البيانات /);
  assert.match(h, /وليس حركة مباشرة/); assert.match(h, /لا تُعرض أي طائرات مفترضة/);
  assert.match(h, /F\.describeErrors\(error\.errors\)/);
  assert.match(h, /aria-label","فتح خريطة "\+m\.name\+" الحية على "\+center\.name\+" في موقع خارجي ونافذة جديدة"/);
  assert.match(h, /rel="noopener noreferrer"|a\.rel="noopener noreferrer"/);
  assert.doesNotMatch(h, /استجاب المصدر باستجابة غير صالحة/, "old vague message removed");
});
