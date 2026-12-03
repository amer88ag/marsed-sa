"use strict";
// Opt-in device location for app/ and the home dashboard (owner request 2026-12-01).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const ML = require("../src/platform/geo/my-location.js");
const places = require("../src/platform/geo/cities.js").placesFor("dashboard");

test("coordinates are rounded to 0.1° (~11 km, owner decision 2026-12-02) before use", () => {
  const p = ML.place(18.21643, 42.50531);
  assert.deepEqual([p.lat, p.lon, p.id, p.approximate], [18.2, 42.5, "here", true]);
  assert.equal(ML.place(NaN, 1), null);
  assert.equal(ML.place(95, 1), null);
});

test("nearest registered city and label", () => {
  const n = ML.nearest({ lat: 18.2, lon: 42.5 }, places);
  assert.equal(n.key, "abha");
  assert.ok(n.km < 6);
  assert.match(ML.label({ lat: 18.2, lon: 42.5 }, places), /أبها/);
  assert.ok(Math.abs(ML.distanceKm({ lat: 24.7136, lon: 46.6753 }, { lat: 21.5433, lon: 39.1728 }) - 846) < 15, "Riyadh–Jeddah ≈ 846 km");
});

test("request: success resolves a rounded place; denial, timeout and no support reject with Arabic text", async () => {
  const ok = { geolocation: { getCurrentPosition: (s) => s({ coords: { latitude: 21.54331, longitude: 39.17279 } }) } };
  assert.deepEqual(await ML.request(ok).then(p => [p.lat, p.lon]), [21.5, 39.2]);
  const deny = { geolocation: { getCurrentPosition: (s, e) => e({ code: 1 }) } };
  await assert.rejects(ML.request(deny), e => e.code === 1 && /لم تسمح/.test(e.message));
  const slow = { geolocation: { getCurrentPosition: (s, e) => e({ code: 3 }) } };
  await assert.rejects(ML.request(slow), e => /مهلة/.test(e.message));
  await assert.rejects(ML.request({}), e => e.code === "unsupported");
});

test("pages ask only after the user picks the option, and never store coordinates", () => {
  for (const [file, src] of [["app/index.html", "../src/platform/geo/my-location.js"], ["index.html", "src/platform/geo/my-location.js"]]) {
    const h = fs.readFileSync(file, "utf8");
    assert.ok(h.includes('<script src="' + src + '"></script>'), file);
    assert.match(h, /موقعي الحالي/, file);
    assert.doesNotMatch(h, /localStorage\.setItem\([^)]*(lat|here\.)/, file + " must not persist coordinates");
    assert.equal((h.match(/getCurrentPosition/g) || []).length, 0, file + " goes through MyLocation.request only");
    assert.match(h, /"here:"\+p\.lat\+","\+p\.lon/, file + " caches per rounded point, not one shared key");
  }
  const dash = fs.readFileSync("index.html", "utf8");
  assert.match(dash, /function placeOf\(key\)\{return key===MyLocation\.KEY\?here:places\[key\]\}/, "the device point never joins the city list");
  assert.match(dash, /لا تشمل موقعك الحالي/, "CHIRPS states it has no series for the device point");
});

test("GPS is never requested automatically when a page is reopened (owner rule), and «here» is not stored as the place", () => {
  const app = fs.readFileSync("app/index.html", "utf8");
  assert.match(app, /\$\("place"\)\.value=lastCity;/);
  assert.doesNotMatch(app, /saved===MyLocation\.KEY\?MyLocation\.KEY/);
  assert.match(app, /if\(!isHere\)\{try\{localStorage\.setItem\("marsed\.app\.place",key\)/);
  const dash = fs.readFileSync("index.html", "utf8");
  for (const h of [app, dash]) assert.doesNotMatch(h, /(^|[^0-9])1 كم|~1 km/, "wording follows the 0.1° rounding");
});

test("dashboard list shows the city actually displayed on load, not «موقعي الحالي» (owner screenshot 2026-12-03)", () => {
  const h = fs.readFileSync("index.html", "utf8");
  const sel = h.indexOf('$("place").value=activeKey;'), init = h.indexOf("initMap();initTripControls();");
  assert.ok(sel > 0 && sel < init, "select synced before the first load");
  assert.match(h, /activeKey="riyadh"/);
});
