"use strict";
// Regression (found 2026-12-03): flight-radar tried "adsbfi" first, but the adapter had no PROVIDERS entry,
// so the page threw on p.name, reported «استجاب المصدر باستجابة غير صالحة» and never showed aircraft.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const A = require("../src/providers/aviation/adsb-v2/adapter.js");
const F = require("../src/services/aviation/flight-radar.js");

test("every provider the radar tries has a name, terms and a URL rule matching the proxy", async () => {
  const src = fs.readFileSync("src/services/aviation/flight-radar.js", "utf8");
  const order = JSON.parse(src.match(/const ORDER = (\[[^\]]+\])/)[1]);
  const proxy = fs.readFileSync("api/flight-radar.js", "utf8");
  for (const id of order) {
    assert.ok(A.PROVIDERS[id] && A.PROVIDERS[id].name && A.PROVIDERS[id].terms, id);
    assert.match(proxy, new RegExp("\\b" + id + ":"), id + " is allowed by the proxy");
  }
  assert.equal(A.buildPointUrl("adsbfi", 24.7, 46.7, 40), "https://opendata.adsb.fi/api/v3/lat/24.7000/lon/46.7000/dist/40");
  assert.match(proxy, /lat\.toFixed\(4\) \+ "\/lon\/" \+ lon\.toFixed\(4\) \+ "\/dist\/" \+ radius/);
});

test("the page shows aircraft from the first provider and survives an unknown provider id", async () => {
  const body = { now: Date.now(), total: 1, ac: [{ hex: "710101", flight: "SVA1020", alt_baro: 35000, gs: 480, track: 270, lat: 24.9, lon: 46.5, seen_pos: 2, dst: 12 }] };
  const fetch = async () => ({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => body, text: async () => JSON.stringify(body) });
  const r = await F.fetchAround(24.7, 46.7, 40, { fetch });
  assert.equal(r.provider, "adsbfi"); assert.equal(r.aircraft.length, 1);
  assert.equal(A.PROVIDERS[r.provider].name, "adsb.fi");
  const page = fs.readFileSync("flights/index.html", "utf8");
  assert.match(page, /var p=A\.PROVIDERS\[r\.provider\]\|\|\{name:r\.provider\};/);
  assert.match(page, /<a href="https:\/\/adsb\.fi\/"[^>]*>adsb\.fi<\/a> \(للاستخدام الشخصي غير التجاري\)/, "attribution with link, as the adsb.fi terms require");
});
