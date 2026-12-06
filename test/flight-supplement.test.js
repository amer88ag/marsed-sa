"use strict";
// FlyItalyADSB as a merged supplement (2026-12-06): key only on the server, honest status when missing.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const A = require("../src/providers/aviation/adsb-v2/adapter.js");
const F = require("../src/services/aviation/flight-radar.js");

const src = fs.readFileSync("api/flight-radar-keyed.js", "utf8");
function handler(fetchImpl, env) {
  const sb = { module: { exports: null }, fetch: fetchImpl, AbortSignal, Number, String, Object, process: { env: env || {} } };
  vm.runInNewContext(src.replace("export default async function handler", "module.exports = async function handler"), sb, { timeout: 1000 });
  return sb.module.exports;
}
function res() { return { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.statusCode = n; return this; }, json(b) { this.body = b; return this; } }; }
const q = { provider: "flyitalyadsb", lat: "24.7136", lon: "46.6753", radius: "54" };

test("keyed proxy: no key configured → 503 provider_not_configured, nothing fetched, not cached", async () => {
  let called = false; const r = res();
  await handler(async () => { called = true; }, {})({ method: "GET", query: q }, r);
  assert.equal(r.statusCode, 503); assert.equal(r.body.error, "provider_not_configured"); assert.equal(called, false); assert.equal(r.headers["Cache-Control"], "no-store");
});

test("keyed proxy: key goes only in the upstream header, never in the URL or the response", async () => {
  let url = "", headers = null; const r = res();
  await handler(async (u, o) => { url = u; headers = o.headers; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ac: [], now: 1 }) }; }, { FLYITALYADSB_API_KEY: "secret-123" })({ method: "GET", query: q }, r);
  assert.equal(url, "https://api.flyitalyadsb.com/api/aircraft/v2/lat/24.7136/lon/46.6753/dist/54");
  assert.equal(headers["x-api-key"], "secret-123");
  assert.doesNotMatch(JSON.stringify(r.body) + JSON.stringify(r.headers), /secret-123/);
  assert.match(r.headers["Cache-Control"], /s-maxage=15/);
});

test("keyed proxy: rejected key, rate limit, bad body, bad params, unknown provider", async () => {
  const run = async (resp, query) => { const r = res(); await handler(async () => resp, { FLYITALYADSB_API_KEY: "k" })({ method: "GET", query: query || q }, r); return r; };
  let r = await run({ ok: false, status: 403, headers: { get: () => null } }); assert.equal(r.statusCode, 502); assert.equal(r.body.error, "provider_key_rejected");
  r = await run({ ok: false, status: 429, headers: { get: k => (k === "Retry-After" ? "60" : null) } }); assert.equal(r.statusCode, 429);
  r = await run({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ nope: 1 }) }); assert.equal(r.body.error, "invalid_provider_payload");
  r = await run(null, { ...q, radius: "999" }); assert.equal(r.statusCode, 400);
  r = await run(null, { ...q, provider: "adsbfi" }); assert.equal(r.body.error, "invalid_provider");
  assert.doesNotMatch(src, /FLYITALYADSB_API_KEY\s*=\s*["']|x-api-key"\s*:\s*["'][^"']/, "no literal key in the source");
});

test("merge: union by hex, fresher position wins, counts and sources reported, nothing averaged", () => {
  const p = A.normalize({ now: 1000, ac: [{ hex: "a1", lat: 24, lon: 46, seen_pos: 10, alt_baro: 30000 }, { hex: "a2", lat: 25, lon: 47, seen_pos: 1 }] }, "adsbfi");
  const e = A.normalize({ now: 2000, ac: [{ hex: "a1", lat: 24.05, lon: 46.05, seen_pos: 2, alt_baro: 31000 }, { hex: "a3", lat: 26, lon: 48, seen_pos: 3 }] }, "flyitalyadsb");
  const m = F.mergeResults(p, e);
  assert.deepEqual(m.aircraft.map(a => a.hex).sort(), ["a1", "a2", "a3"]);
  const a1 = m.aircraft.find(a => a.hex === "a1"); assert.equal(a1.lat, 24.05); assert.equal(a1.altitude_ft, 31000); assert.equal(a1.provider || "flyitalyadsb", "flyitalyadsb");
  assert.deepEqual(m.counts, { primary: 2, extra: 2, both: 1 }); assert.deepEqual(m.sources, ["adsbfi", "flyitalyadsb"]);
  assert.equal(m.generated_at, new Date(1000).toISOString(), "older snapshot decides freshness");
  assert.equal(F.mergeResults(p, { failed: true }), p, "failed supplement leaves the primary untouched");
  const only = F.mergeResults(null, e); assert.equal(only.aircraft.length, 2); assert.deepEqual(only.sources, ["flyitalyadsb"]);
});

test("fetchSupplement: success, not configured (503) and network failure never throw (except abort)", async () => {
  const ok = await F.fetchSupplement(24.7, 46.7, 54, { fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ac: [{ hex: "b1", lat: 24.8, lon: 46.8, seen_pos: 1 }], now: Date.now() }) }) });
  assert.equal(ok.provider, "flyitalyadsb"); assert.equal(ok.aircraft.length, 1);
  const nc = await F.fetchSupplement(24.7, 46.7, 54, { fetch: async () => ({ ok: false, status: 503, headers: { get: () => null }, json: async () => ({ error: "provider_not_configured" }) }) });
  assert.equal(nc.failed, true); assert.equal(nc.notConfigured, true);
  const down = await F.fetchSupplement(24.7, 46.7, 54, { fetch: async () => { throw new TypeError("network"); } });
  assert.equal(down.failed, true);
  assert.match(F.describeErrors([{ provider: "flyitalyadsb", kind: "http", status: 503 }]), /FlyItalyADSB: غير مفعّل/);
  assert.ok(A.PROVIDERS.flyitalyadsb && /CC BY-SA 4\.0/.test(A.PROVIDERS.flyitalyadsb.license));
});

test("page: both sources requested together, attribution shown, readable external links on the dark skin", () => {
  const h = fs.readFileSync("flights/index.html", "utf8");
  assert.match(h, /F\.fetchSupplement\(center\.lat,center\.lon,radius,opt\)/); assert.match(h, /F\.mergeResults\(/);
  assert.match(h, /Flight data: <a href="https:\/\/flyitalyadsb\.com\/"[^>]*>FlyItalyADSB \(flyitalyadsb\.com\)<\/a>، <a href="https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"/);
  assert.match(h, /body\.app-skin #liveMapLinks \.btn\{background:#e6f0fb;color:#0b4f8a/);
  assert.match(h, /غير مفعّل بعد \(يحتاج مفتاحاً مجانياً في إعدادات الخادم\)/);
  const prov = JSON.parse(fs.readFileSync("config/providers.json", "utf8")); const list = prov.providers || prov;
  assert.equal(list.find(p => p.id === "flyitalyadsb").auth_mode, "api_key_server_env");
  assert.match(fs.readFileSync("docs/DATA_SOURCES.md", "utf8"), /FlyItalyADSB \(`flyitalyadsb`\)/);
});
