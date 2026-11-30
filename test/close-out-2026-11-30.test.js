// Close-out of open PRs #24 / #20 / #26 onto current main (2026-11-30).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const CC = require("../src/services/weather/city-comparison.js");
const G = require("../src/platform/geo/google-workspace.js");
const AQ = require("../src/services/air/air-quality.js");
const registry = require("../src/platform/geo/cities.js");

const places = registry.placesFor("dashboard");
const keys = Object.keys(places);
const city = (t, max, min, p, e) => ({ current: { temperature: t }, today: { temperature_max: max, temperature_min: min, precipitation: p }, location: { elevation_m: e } });

// ---- #24: national comparison ------------------------------------------------
test("comparison covers the 13 dashboard cities from the registry", () => {
  assert.equal(keys.length, 13);
  assert.ok(keys.includes("abha") && keys.includes("riyadh"));
});
test("sorting: descending, missing values last, ties keep registry order", () => {
  const data = { riyadh: city(22, 28, 15, 0, 612), abha: city(14, 21, 13, 0.4, 2200), jeddah: city(28, 31, 24, null, 12), tabuk: null };
  const ks = ["riyadh", "abha", "jeddah", "tabuk", "dammam"];
  assert.deepEqual(CC.order(ks, data, "temperature"), ["jeddah", "riyadh", "abha", "tabuk", "dammam"]);
  assert.deepEqual(CC.order(ks, data, "precip"), ["abha", "riyadh", "jeddah", "tabuk", "dammam"]);
  assert.deepEqual(CC.order(ks, data, "registry"), ks);
  assert.deepEqual(CC.order(ks, data, undefined), ks);
});
test("extremes ignore missing data and never treat it as zero", () => {
  const data = { a: city(10, 15, 5, 0, 0), b: city(null, null, null, null, null), c: city(-2, 3, -6, 0, 0) };
  const ex = CC.extremes(["a", "b", "c", "d"], data);
  assert.equal(ex.available, 3);
  assert.equal(ex.total, 4);
  assert.equal(ex.hottest.key, "a");
  assert.equal(ex.coolest.key, "c");
  assert.equal(ex.coolest.value, -2);
  assert.equal(ex.wettest.value, 0);
  assert.equal(ex.any_rain, false, "0 mm everywhere is 'no rain', not a wettest city");
  const none = CC.extremes(["x"], {});
  assert.deepEqual([none.available, none.hottest, none.wettest, none.any_rain], [0, null, null, false]);
});
test("dashboard uses the batched overview for the comparison (no per-city fetch loop)", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.match(html, /CityComparison\.order\(keys,radarData,mode\)/);
  assert.match(html, /CityComparison\.extremes\(keys,radarData\)/);
  assert.match(html, /id="compareSummary"/);
  assert.match(html, /fetchOverviewBatch\(locations/);
  assert.doesNotMatch(html, /Object\.keys\(places\)\.map\(async function/);
  assert.match(html, /if\(requestId!==radarRequestId\)return;/, "stale overview responses are discarded");
  assert.match(html, /src\/services\/weather\/city-comparison\.js/);
});

// ---- #20: air quality and dust ----------------------------------------------
test("air-quality requests are valid for every city offered on the page", () => {
  const all = Object.assign({}, registry.placesFor("asir"), places);
  for (const [k, p] of Object.entries(all)) {
    const u = new URL(AQ.buildUrl(p, 3));
    assert.equal(u.hostname, "air-quality-api.open-meteo.com", k);
    assert.equal(Number(u.searchParams.get("latitude")), p.lat, k);
    assert.equal(u.searchParams.get("timezone"), "Asia/Riyadh", k);
  }
});
test("air page labels values as CAMS model estimates with their valid time and age", () => {
  const html = fs.readFileSync("air/index.html", "utf8");
  assert.match(html, /تقدير نموذج CAMS/);
  assert.match(html, /ليست قراءة محطة/);
  assert.match(html, /وقت القيمة غير مذكور في رد المصدر/);
  assert.match(html, /الساعات القادمة · توقع نموذج CAMS/);
  assert.match(html, /SaudiTime\.ageText\(age\)/);
  const d = AQ.normalize({ hourly: { time: ["t"], pm10: [null], dust: [0] }, current: { us_aqi: null } });
  assert.equal(d.series.pm10[0], null);
  assert.equal(d.series.dust[0], 0);
  assert.equal(d.current.us_aqi, null);
});

// ---- #26: Google Maps / Earth links and KML ---------------------------------
test("Google links and KML use the right coordinate order and reject bad points", () => {
  const f = { type: "point", name: "أبها", coordinates: [{ lat: 18.2164, lon: 42.5053 }] };
  assert.equal(G.mapsUrl(f), "https://www.google.com/maps/search/?api=1&query=18.2164%2C42.5053");
  assert.equal(G.earthUrl(f), "https://earth.google.com/web/search/18.2164%2C42.5053");
  assert.match(G.toKml([f]), /<coordinates>42\.5053,18\.2164,0<\/coordinates>/);
  assert.equal(G.mapsUrl({ type: "point", coordinates: [{ lat: 95, lon: 42 }] }), null);
  assert.equal(G.normalizeFeature({ type: "point", coordinates: [{ lat: "", lon: 42 }] }), null);
});
test("elevation and satellite pages open the point / map centre in Google Maps and Earth", () => {
  const el = fs.readFileSync("elevation/index.html", "utf8");
  assert.match(el, /google-workspace\.js/);
  assert.match(el, /id="gMaps"/); assert.match(el, /id="gEarth"/); assert.match(el, /id="gKml"/);
  assert.match(el, /GoogleGeoWorkspace\.toKml\(\[f\]\)/);
  assert.match(el, /application\/vnd\.google-earth\.kml\+xml/);
  const sat = fs.readFileSync("satellite/index.html", "utf8");
  assert.match(sat, /map\.on\("moveend",syncGeo\)/);
  assert.match(sat, /GoogleGeoWorkspace\.earthUrl\(f\)/);
  for (const html of [el, sat]) assert.doesNotMatch(html, /maps\.googleapis\.com|key=AIza/, "no Google API key or paid API");
});

// ---- Owner decision 2026-11-26: NCM excluded ---------------------------------
test("no page links to NCM services or invites requesting NCM credentials", () => {
  for (const p of ["index.html", "satellite/index.html"]) {
    const html = fs.readFileSync(p, "utf8");
    assert.doesNotMatch(html, /ncm\.gov\.sa/, p);
    assert.doesNotMatch(html, /طلب اعتماد API ↗/, p);
    assert.match(html, /مستبعد من التكامل/, p);
  }
  const sat = fs.readFileSync("satellite/index.html", "utf8");
  assert.doesNotMatch(sat, /يتطلب اعتماد API/);
  assert.doesNotMatch(sat, /<meta name="description"[^>]*المركز الوطني للأرصاد/);
});
