"use strict";
// Astronomy extras: night quality, events, crescent visibility, eclipse simulation, dark sites, point-to-identify.
// Reference values below were checked against published sources (cited inline); tolerances reflect
// the precision those sources give, not the precision we would like.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const A = require("../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js");
const NQ = require("../src/services/sky/night-quality.js");
const EV = require("../src/services/sky/sky-events.js");
const CR = require("../src/services/sky/crescent.js");
const ES = require("../src/services/sky/eclipse-sim.js");
const DS = require("../src/services/sky/dark-sites.js");
const PI = require("../src/services/sky/point-identify.js");

const RIYADH = new A.Observer(24.71, 46.67, 0), MAKKAH = new A.Observer(21.42, 39.83, 0);
const local = iso => new Date(Date.parse(iso) + 3 * 3600000).toISOString().slice(11, 16); // UTC+3 HH:MM

// ---------- 1) night quality ----------
test("night quality: URLs send only a 0.1°-rounded position, no keys", () => {
  for (const u of [NQ.forecastUrl(18.2234, 42.5678), NQ.airUrl(18.2234, 42.5678)]) {
    assert.match(u, /latitude=18\.2&longitude=42\.6/);
    assert.doesNotMatch(u, /18\.22|42\.56|key|token/i);
  }
});
test("night quality: clear dark sky scores 10; clouds, dust and a high bright Moon lower it; no cloud data → no score", () => {
  assert.equal(NQ.score({ cloud_low: 0, cloud_mid: 0, cloud_high: 0, aod: 0.05, rh: 30, wind: 5, moon_alt: -10, moon_ill: 1 }).score, 10);
  const cloudy = NQ.score({ cloud_low: 80, cloud_mid: 0, cloud_high: 0, aod: 0.05, rh: 30, wind: 5, moon_alt: -10, moon_ill: 0 });
  assert.ok(cloudy.score <= 2.1, String(cloudy.score));
  const dusty = NQ.score({ cloud_low: 0, cloud_mid: 0, cloud_high: 0, aod: 0.7, rh: 30, wind: 5, moon_alt: -10, moon_ill: 0 });
  assert.ok(dusty.score < 2, String(dusty.score)); assert.equal(NQ.mainReason(dusty), "الغبار والعوالق");
  const moon = NQ.score({ cloud_low: 0, cloud_mid: 0, cloud_high: 0, aod: 0.05, rh: 30, wind: 5, moon_alt: 60, moon_ill: 1 });
  assert.equal(moon.score, 4); assert.equal(NQ.mainReason(moon), "ضوء القمر");
  const none = NQ.score({ cloud_low: null, cloud_mid: null, cloud_high: null, aod: 0.1 });
  assert.equal(none.score, null); assert.deepEqual(none.missing, ["cloud"]);
  const noAir = NQ.score({ cloud_low: 0, cloud_mid: 0, cloud_high: 0, aod: null, rh: 30, wind: 5, moon_alt: -1, moon_ill: 0 });
  assert.deepEqual(noAir.missing, ["aod"], "missing dust is reported, not guessed");
});
test("night quality: hourly accepts unix and ISO-GMT times and keeps only tonight's dark spell", () => {
  const t0 = Date.parse("2026-12-02T12:00:00Z"), n = 30, mk = f => Array.from({ length: n }, (_, i) => f(i));
  const fc = { hourly: { time: mk(i => (t0 + i * 3600000) / 1000), cloud_cover_low: mk(() => 0), cloud_cover_mid: mk(() => 0), cloud_cover_high: mk(() => 0), relative_humidity_2m: mk(() => 30), wind_speed_10m: mk(() => 5), visibility: mk(() => 30000) } };
  const air = { hourly: { time: mk(i => new Date(t0 + i * 3600000).toISOString().slice(0, 16)), aerosol_optical_depth: mk(() => 0.2), dust: mk(() => 20) } };
  const rows = NQ.hourly(fc, air, RIYADH);
  assert.ok(rows.every(r => r.aod === 0.2), "air rows joined by time across formats");
  const night = NQ.night(rows, new Date(t0));
  assert.ok(night.hours.length >= 9 && night.hours.length <= 12, String(night.hours.length));
  assert.ok(night.hours.every(h => h.sun_alt < -12));
  for (let i = 1; i < night.hours.length; i++) assert.equal(Date.parse(night.hours[i].time) - Date.parse(night.hours[i - 1].time), 3600000);
});

// ---------- 4/8) events and calendar ----------
test("events: outer-planet oppositions 2026–27 match published dates (±1 day)", () => {
  // Published dates (e.g. In-The-Sky.org / NASA): Jupiter 2026-01-10, Neptune 2026-09-26, Saturn 2026-10-04,
  // Uranus 2026-11-25, Jupiter 2027-02-11, Mars 2027-02-19.
  const ev = EV.events(RIYADH, new Date("2026-01-01T00:00Z"), new Date("2027-03-01T00:00Z"), {}).filter(e => e.kind === "opposition");
  const want = { "المشتري|2026": "2026-01-10", "نبتون|2026": "2026-09-26", "زحل|2026": "2026-10-04", "أورانوس|2026": "2026-11-25", "المشتري|2027": "2027-02-11", "المريخ|2027": "2027-02-19" };
  for (const [k, d] of Object.entries(want)) {
    const [name, y] = k.split("|"), e = ev.find(x => x.title_ar.includes(name) && x.time.startsWith(y));
    assert.ok(e, k); assert.ok(Math.abs(Date.parse(e.time) - Date.parse(d + "T12:00Z")) <= 1.5 * 86400000, k + " " + e.time);
  }
  assert.ok(!ev.some(e => e.title_ar.includes("المريخ") && e.time.startsWith("2026-01")), "Mars solar conjunction is not reported as opposition");
});
test("events: lunar eclipse 3 Mar 2026 is listed and the ICS file is valid", () => {
  const ev = EV.events(RIYADH, new Date("2026-03-01T00:00Z"), new Date("2026-03-10T00:00Z"), {});
  const le = ev.find(e => e.kind === "lunar_eclipse"); assert.ok(le); assert.match(le.time, /^2026-03-03/);
  const ics = EV.ics(ev, "اختبار");
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /END:VCALENDAR\r\n?$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, ev.length);
  assert.ok(ics.split("\r\n").every(l => Buffer.byteLength(l, "utf8") <= 75), "lines folded to 75 octets");
});

// ---------- 2) crescent ----------
test("crescent: 19–20 March 2026 (Shawwal 1447) agrees with published predictions", () => {
  // Riyadh 19 Mar: lag ≈ 30 min, elongation ≈ 6.9–7.0° (ICOP); naked-eye sighting impossible.
  const r19 = CR.evaluate(RIYADH, new Date("2026-03-19T12:00Z"), { tzHours: 3 });
  assert.ok(Math.abs(r19.lag_min - 30) <= 2, String(r19.lag_min));
  assert.ok(Math.abs(r19.arcl_topo - 7.0) <= 0.3, String(r19.arcl_topo));
  assert.notEqual(r19.odeh.zone, "A"); assert.notEqual(r19.odeh.zone, "B");
  // Makkah 20 Mar: HM Nautical Almanac Office gives sunset 18:32, moonset 20:01 local; easily visible.
  const m20 = CR.evaluate(MAKKAH, new Date("2026-03-20T12:00Z"), { tzHours: 3 });
  assert.ok(Math.abs(Date.parse(m20.sunset) - Date.parse("2026-03-20T15:32Z")) <= 2 * 60000, local(m20.sunset));
  assert.ok(Math.abs(Date.parse(m20.moonset) - Date.parse("2026-03-20T17:01Z")) <= 2 * 60000, local(m20.moonset));
  assert.equal(m20.odeh.zone, "A"); assert.equal(m20.yallop.cls, "A");
});
test("crescent: before conjunction there is no new crescent; a moon setting first is not visible", () => {
  const r = CR.aroundNewMoon(RIYADH, new Date("2026-12-02T00:00Z"));
  assert.match(r.conjunction, /^2026-12-09/);
  assert.equal(r.evenings[0].reason, "not_new_moon_period");
  const grid = CR.grid(new Date(r.evenings[1].sunset), { south: 16, north: 32, west: 34, east: 56 }, 2, {});
  assert.ok(grid.length > 50 && grid.every(c => c.verdict === "sets_before_sun" || "ABCD".includes(c.odeh)));
});
test("hilal page says it is an estimate, not an official announcement", () => {
  const h = fs.readFileSync("hilal/index.html", "utf8");
  assert.match(h, /تقدير فلكي وليس إعلاناً/); assert.match(h, /إعلان رسمي/);
});

// ---------- 5) eclipses ----------
test("eclipse: umbral magnitudes match NASA within 0.01 (Meeus 1/50 enlargement)", () => {
  // NASA GSFC: 2026-03-03 total, U.mag 1.151; 2026-08-28 partial, U.mag 0.930.
  for (const [from, nasa] of [["2026-02-01", 1.151], ["2026-08-01", 0.930]]) {
    const pk = A.SearchLunarEclipse(A.MakeTime(new Date(from))).peak.date;
    const m = ES.lunarFrame(pk, RIYADH).umbral_magnitude;
    assert.ok(Math.abs(m - nasa) <= 0.01, from + " " + m);
  }
});
test("eclipse: 2 Aug 2027 from Riyadh is partial (~76 %), and total from Jeddah", () => {
  const ry = ES.next(RIYADH, new Date("2027-01-01T00:00Z")).solar;
  assert.match(ry.peak, /^2027-08-02/); assert.equal(ry.kind, "partial");
  assert.ok(Math.abs(ry.obscuration - 0.76) < 0.03, String(ry.obscuration));
  const jd = ES.next(new A.Observer(21.49, 39.19, 0), new Date("2027-01-01T00:00Z")).solar;
  assert.equal(jd.kind, "total"); assert.ok(jd.total_begin && jd.total_end);
});
test("eclipse page warns about looking at the Sun", () => {
  assert.match(fs.readFileSync("eclipse/index.html", "utf8"), /ISO 12312-2/);
});

// ---------- 7) dark sites ----------
test("dark sites: tile maths and ranking prefer the nearest dark-enough place away from the city", () => {
  const t = DS.tileOf(24.71, 46.67, 8); assert.equal(Math.floor(t.x), 161); assert.equal(Math.floor(t.y), 109);
  assert.match(DS.tileUrl(161, 110), /BlackMarble_2016\/default\/2016-01-01\/GoogleMapsCompatible_Level8\/8\/110\/161\.jpg$/); // tileUrl(x, y) order
  const c = { lat: 24.7, lon: 46.7 };
  // A bright city at the centre; everything else dark.
  const lights = DS.lightGrid(c, 150, 3, (la, lo) => DS.km(c, { lat: la, lon: lo }) < 20 ? 1 : 0);
  const r = DS.rank(c, lights, { searchKm: 120 });
  assert.ok(r.here > 0 && r.places.length >= 3);
  assert.ok(r.places[0].dark_enough && r.places[0].relative <= 0.1);
  assert.ok(r.places[0].km < 80, "nearest dark-enough place first: " + r.places[0].km);
  for (let i = 0; i < r.places.length; i++) for (let j = i + 1; j < r.places.length; j++) assert.ok(DS.km(r.places[i], r.places[j]) >= 25);
});

// ---------- 6) point to identify ----------
test("point-identify: picks the object at the centre, prefers bright ones, respects the radius", () => {
  assert.ok(Math.abs(PI.separation(0, 0, 0, 90) - 90) < 1e-9);
  const c = [{ kind: "star", alt: 40, az: 100, mag: 4, label: "خافت" }, { kind: "star", alt: 40.6, az: 100.6, mag: 0, label: "لامع" }, { kind: "planet", alt: 20, az: 100, mag: -2, label: "كوكب" }];
  assert.equal(PI.identify(c, { alt: 40.2, az: 100.2 }, 60).best.label, "لامع");
  assert.equal(PI.identify(c, { alt: 40, az: 100 }, 60).best.label, "خافت");
  assert.equal(PI.identify(c, { alt: 70, az: 300 }, 60).best, null);
  assert.equal(PI.identify([{ kind: "moon", alt: 30, az: 10, mag: -12, label: "القمر" }, { kind: "star", alt: 30.5, az: 10, mag: 1, label: "نجم" }], { alt: 30.4, az: 10 }, 60).best.label, "القمر");
  assert.equal(PI.radiusFor(120), 8); assert.equal(PI.radiusFor(10), 2);
});

// ---------- wiring and privacy ----------
const NEW_PAGES = ["night", "hilal", "eclipse", "calendar", "compass"];
test("new astronomy pages: scripts exist, shared tabs, no direct geolocation, no keys", () => {
  for (const p of NEW_PAGES) {
    const html = fs.readFileSync(p + "/index.html", "utf8"), app = fs.readFileSync(p + "/" + p + "-app.js", "utf8");
    for (const m of html.matchAll(/<script src="([^"]+)"/g)) assert.ok(fs.existsSync(require("path").join(p, m[1])), p + ": " + m[1]);
    for (const q of ["sat-radar", "sky", "moon", ...NEW_PAGES]) assert.match(html, new RegExp('href="(\\.\\./' + q + '/|\\./)"'), p + " → " + q);
    assert.doesNotMatch(html + app, /getCurrentPosition|watchPosition/, p + ": location only through MyLocation");
    assert.doesNotMatch(html + app, /api[_-]?key|apikey|secret|token=/i, p);
  }
  for (const p of ["sky", "moon", "sat-radar"]) for (const q of NEW_PAGES) assert.match(fs.readFileSync(p + "/index.html", "utf8"), new RegExp('href="\\.\\./' + q + '/"'), p + " → " + q);
});
test("place picker never restores GPS automatically and requests it only on choice", () => {
  const src = fs.readFileSync("assets/js/astro-common.js", "utf8");
  assert.match(src, /saved !== MyLocation\.KEY/);
  assert.match(src, /if \(v === MyLocation\.KEY\)[\s\S]*MyLocation\.request\(\)/);
  assert.doesNotMatch(src, /getCurrentPosition/);
});
test("dark sites and satellites in AR load only on a tap", () => {
  const night = fs.readFileSync("night/night-app.js", "utf8"), sky = fs.readFileSync("sky/sky-app.js", "utf8");
  assert.match(night, /\$\("darkBtn"\)\.onclick = function \(\) \{[\s\S]*DarkSites\.tilesAround/);
  assert.match(sky, /\$\("arSats"\)\.onclick = function \(\) \{[\s\S]*SatRadar\.loadGroup\("visual"\)/);
  assert.doesNotMatch(sky.replace(/\$\("arSats"\)\.onclick[\s\S]*?\n  \};/, ""), /loadGroup/, "no other satellite download in the sky guide");
});
test("AR satellites use the place's lat/lon (Astronomy.Observer has latitude/longitude, not lat/lon)", () => {
  const sky = fs.readFileSync("sky/sky-app.js", "utf8");
  assert.doesNotMatch(sky, /S\.obs\.(lat|lon)\b/);
  assert.match(sky, /lat: S\.place\.lat, lon: S\.place\.lon/);
});
test("identification confidence: high only after a recent plate solve; rivals make it ambiguous; never 'certain'", () => {
  const near = PI.identify([{ kind: "star", alt: 40, az: 100, mag: 1, label: "أ" }], { alt: 40.2, az: 100 }, 60);
  assert.equal(PI.confidence(near, null).level, "approx");
  assert.equal(PI.confidence(near, { ageSec: 30, errDeg: 0.1 }).level, "high");
  assert.equal(PI.confidence(near, { ageSec: 300, errDeg: 0.1 }).level, "approx", "old match does not count");
  const two = PI.identify([{ kind: "star", alt: 40, az: 100, mag: 2, label: "أ" }, { kind: "star", alt: 40.4, az: 100, mag: 2, label: "ب" }], { alt: 40.15, az: 100 }, 60);
  assert.equal(PI.confidence(two, null).level, "ambiguous");
  assert.equal(PI.confidence(two, { ageSec: 10, errDeg: 0.1 }).level, "ambiguous", "two stars within 1° stay ambiguous even after a match");
  assert.equal(PI.confidence({ best: null, others: [], radius: 5 }, null), null);
  for (const c of [PI.confidence(near, null), PI.confidence(near, { ageSec: 1, errDeg: 0.05 })]) assert.doesNotMatch(c.ar + c.note, /100|مؤكد تماماً|دقيق تماماً/);
});
test("identification circle is optional (off by default) and shows the full card in the camera", () => {
  const sky = fs.readFileSync("sky/sky-app.js", "utf8"), html = fs.readFileSync("sky/index.html", "utf8");
  assert.match(html, /id="arIdToggle"[^>]*aria-pressed="false"/);
  assert.match(sky, /localStorage\.getItem\("marsed\.sky\.idcircle"\) === "1"/);
  assert.match(sky, /if \(!AR\.idOn \|\| AR\.focus\) \{ el\.hidden = true;/);
  assert.match(sky, /cardHtml\(current\(/);
});

// ---------- compass ----------
const CP = require("../src/services/sky/compass.js");
test("compass: Qibla bearings match published values (±0.1°)", () => {
  // Widely published great-circle Qibla directions: London 118.99°, New York 58.48°, Jakarta 295.15°.
  for (const [lat, lon, want] of [[51.5074, -0.1278, 118.99], [40.7128, -74.006, 58.48], [-6.2088, 106.8456, 295.15]]) {
    assert.ok(Math.abs(CP.qibla(lat, lon) - want) <= 0.1, lat + " " + CP.qibla(lat, lon));
  }
  assert.ok(Math.abs(CP.distanceKm(51.5074, -0.1278, CP.KAABA.lat, CP.KAABA.lon) - 4794) < 15);
});
test("compass: heading from DeviceOrientation (flat → top edge, upright → camera; W3C alpha is counter-clockwise)", () => {
  assert.equal(CP.rawHeading(0, 0, 0, 0).heading, 0);
  assert.equal(CP.rawHeading(30, 0, 0, 0).heading, 330);
  assert.equal(CP.rawHeading(90, 0, 0, 0).heading, 270);
  const up = CP.rawHeading(30, 90, 0, 0); assert.equal(up.mode, "upright"); assert.ok(Math.abs(up.heading - 330) < 1e-6);
  assert.equal(CP.rawHeading(0, 0, 0, 90).heading, 90, "landscape: screen-up is the device x axis");
  assert.equal(CP.rawHeading(0, 0, 0, 0).mode, "flat");
});
test("compass: calibration on the Sun's shadow / Moon gives the signed correction; quality and spread", () => {
  assert.equal(CP.referenceAzimuth("shadow", 200, 0), 20);
  assert.equal(CP.referenceAzimuth("moon", 0, 123), 123);
  assert.equal(CP.calibrationOffset(355, 5), 10);
  assert.equal(CP.calibrationOffset(10, 355), -15);
  assert.ok(CP.circularStd([359, 0, 1]) < 1); assert.ok(CP.circularStd([0, 90, 180, 270]) > 50);
  assert.equal(CP.quality(-1, 0).id, "bad"); assert.equal(CP.quality(5, 1).id, "good"); assert.equal(CP.quality(15, 1).id, "fair");
  assert.equal(CP.quality(null, 10).id, "bad"); assert.equal(CP.quality(null, 1).id, "unknown");
  assert.equal(CP.name16(0), "شمال"); assert.equal(CP.name16(244), "غرب جنوب غرب");
});
test("compass page: true north uses WMM, falls back to magnetic only when the model is missing, nothing sent out", () => {
  const app = fs.readFileSync("compass/compass-app.js", "utf8");
  assert.match(app, /MagneticDeclination\.compute/);
  assert.match(app, /if \(!S\.wmm\) \{ ref\("mag"\); \$\("refTrue"\)\.disabled = true; \}/);
  assert.doesNotMatch(app.replace('fetch("../vendor/wmm/2025/wmm-2025.json")', ""), /fetch\(|XMLHttpRequest|HttpClient/);
  assert.match(app, /requestPermission/);
});

// ---------- camera guide ----------
const AG = require("../src/services/sky/ar-guide.js");
test("camera guide: one instruction at a time — turn first, then tilt, then hold", () => {
  assert.equal(AG.aim({ alt: 20, az: 100 }, { alt: 40, az: 130 }).action, "right");
  assert.equal(AG.aim({ alt: 20, az: 100 }, { alt: 40, az: 70 }).action, "left");
  assert.equal(AG.aim({ alt: 20, az: 130 }, { alt: 45, az: 131 }).action, "up");
  assert.equal(AG.aim({ alt: 60, az: 130 }, { alt: 30, az: 131 }).action, "down");
  assert.equal(AG.aim({ alt: 39, az: 129 }, { alt: 40, az: 130 }).action, "hold");
  assert.equal(AG.aim({ alt: 20, az: 350 }, { alt: 20, az: 10 }).action, "right", "wraps across north");
  assert.match(AG.aim({ alt: 20, az: 0 }, { alt: 20, az: 170 }).ar, /خلفك/);
  // Near the zenith tilt comes first (azimuth is meaningless there).
  assert.equal(AG.aim({ alt: 30, az: 0 }, { alt: 85, az: 120 }).action, "up");
});
test("camera guide: steps — sensors, compass, choose, aim, hold, confirm, done", () => {
  const base = { motion: true, hasCompass: true, spreadDeg: 1, calibrated: false, pose: { alt: 40, az: 130 }, holdMs: 0, matched: false, cameraOk: true, lockDeg: 3 };
  const T = { alt: 40, az: 130, name: "سهيل" };
  assert.equal(AG.next(Object.assign({}, base, { motion: null })).step, 1);
  assert.equal(AG.next(Object.assign({}, base, { motion: false })).step, 1);
  assert.equal(AG.next(Object.assign({}, base, { hasCompass: false })).action, "calibrate");
  assert.equal(AG.next(Object.assign({}, base, { spreadDeg: 12 })).action, "figure8");
  assert.equal(AG.next(Object.assign({}, base, { target: null })).action, "choose");
  assert.equal(AG.next(Object.assign({}, base, { target: { alt: -5, az: 0, name: "س" } })).action, "choose");
  assert.equal(AG.next(Object.assign({}, base, { target: T, pose: { alt: 40, az: 100 } })).step, 4);
  assert.equal(AG.next(Object.assign({}, base, { target: T, holdMs: 300 })).step, 5);
  assert.equal(AG.next(Object.assign({}, base, { target: T, holdMs: 1500 })).action, "confirm");
  const done = AG.next(Object.assign({}, base, { target: T, holdMs: 1500, matched: true }));
  assert.equal(done.action, "done"); assert.ok(done.done.every(Boolean));
  assert.deepEqual(AG.suggestions([{ alt: 30, mag: 3 }, { alt: 30, mag: -1 }, { alt: 5, mag: -4 }, { alt: 50, mag: 0.5 }], 6).map(x => x.mag), [-1, 0.5]);
});
test("camera guide is wired into the sky camera and can be hidden", () => {
  const html = fs.readFileSync("sky/index.html", "utf8"), sky = fs.readFileSync("sky/sky-app.js", "utf8");
  assert.match(html, /src="\.\.\/src\/services\/sky\/ar-guide\.js"/);
  assert.match(html, /id="arGuideToggle"/);
  assert.match(sky, /guideStep\(W, H, d, fov, pose\);/);
  assert.match(sky, /localStorage\.setItem\("marsed\.sky\.guide"/);
});
test("compass: Qibla uncertainty from the 0.1° location rounding is computed and shown honestly", () => {
  assert.ok(CP.qiblaUncertainty(24.7, 46.7) < 1, "Riyadh well under 1°");
  assert.ok(CP.qiblaUncertainty(21.5, 39.2) > 4, "Jeddah: several degrees");
  assert.ok(CP.qiblaUncertainty(21.4, 39.9) > 10, "inside Makkah the rounded direction is meaningless");
  const app = fs.readFileSync("compass/compass-app.js", "utf8");
  assert.match(app, /if \(u > 10\) \$\("qline"\)\.innerHTML = "<b>القبلة غير متاحة بدقة هنا\.<\/b>/);
  assert.match(app, /if \(qiblaUnc\(\) <= 10\) g \+= mark\(/);
});
test("device location: high accuracy and a fresh fix requested; coordinates still rounded to 0.1°", () => {
  const ML = require("../src/platform/geo/my-location.js");
  let opts = null;
  const nav = { geolocation: { getCurrentPosition: (ok, _f, o) => { opts = o; ok({ coords: { latitude: 21.4512, longitude: 39.8734, accuracy: 14.6 } }); } } };
  return ML.request(nav).then(p => {
    assert.equal(opts.enableHighAccuracy, true); assert.ok(opts.maximumAge <= 60000);
    assert.deepEqual([p.lat, p.lon], [21.5, 39.9]); assert.equal(p.gps_accuracy_m, 15);
  });
});

// ---------- GNSS sky ----------
const GS = require("../src/services/space/gnss-sky.js");
test("GNSS: CelesTrak names map to systems and PRNs (GLONASS numbers are not shown as PRNs)", () => {
  assert.deepEqual(GS.classify("GPS BIIF-1  (PRN 25)"), { system: "gps", prn: "G25" });
  assert.deepEqual(GS.classify("GSAT0101 (GALILEO-PRN E11)"), { system: "galileo", prn: "E11" });
  assert.deepEqual(GS.classify("BEIDOU-3 M1 (C19)"), { system: "beidou", prn: "C19" });
  assert.deepEqual(GS.classify("COSMOS 2433 (720)"), { system: "glonass", prn: null });
  assert.equal(GS.classify("QZS-2 (QZSS/PRN 184)").system, "other");
});
test("GNSS: DOP matches an independent least-squares computation; one clock per system", () => {
  // Reference values computed with numpy for: zenith + three satellites at 10° elevation, 120° apart.
  const s = [{ az: 0, el: 90, system: "gps" }, { az: 0, el: 10, system: "gps" }, { az: 120, el: 10, system: "gps" }, { az: 240, el: 10, system: "gps" }];
  const d = GS.dop(s, 5);
  assert.ok(Math.abs(d.hdop - 1.1725) < 1e-3 && Math.abs(d.vdop - 1.3973) < 1e-3 && Math.abs(d.pdop - 1.8241) < 1e-3 && Math.abs(d.gdop - 1.9646) < 1e-3);
  assert.equal(GS.dop(s.slice(0, 3), 5).pdop, null, "fewer than 4 satellites: no solution");
  const mixed = s.concat([{ az: 60, el: 40, system: "galileo" }]);
  assert.ok(Math.abs(GS.dop(mixed, 5).pdop - d.pdop) < 1e-9, "a single Galileo satellite only fixes its own clock: no gain");
  assert.equal(GS.dop(s, 15).n, 1, "elevation mask applied");
  assert.equal(GS.dopLabel(1.2).id, "excellent"); assert.equal(GS.dopLabel(null).id, "unknown");
  assert.deepEqual(GS.counts(mixed, 20), { gps: 1, galileo: 1, glonass: 0, beidou: 0, other: 0 });
});
test("compass page says signal strength and the phone's real satellites are not available in a browser", () => {
  const html = fs.readFileSync("compass/index.html", "utf8"), app = fs.readFileSync("compass/compass-app.js", "utf8");
  assert.match(html, /محسوبة وليست ما يستقبله جوالك/);
  assert.match(app, /قوة الإشارة لكل قمر: <b>غير متاحة في المتصفح<\/b>/);
  assert.match(app, /\$\("gnssBtn"\)\.onclick = function \(\) \{[\s\S]*SatRadar\.loadGroup\("gnss"\)/, "loaded on tap only");
});

// ---------- audit fixes (2026-12-02) ----------
test("hilal «previous conjunction» searches backward (forward search from now−32 d picked a month too early)", () => {
  const t = A.MakeTime(new Date("2026-11-10T12:00Z"));
  assert.match(A.SearchMoonPhase(0, t, -32).date.toISOString(), /^2026-11-09/);
  assert.match(fs.readFileSync("hilal/hilal-app.js", "utf8"), /SearchMoonPhase\(0, A\.MakeTime\(new Date\(\)\), -32\)/);
});
test("astronomy pages format times in Saudi time whatever the phone's time zone", () => {
  const src = fs.readFileSync("assets/js/astro-common.js", "utf8");
  assert.equal((src.match(/timeZone: TZ/g) || []).length, 3);
  global.document = { getElementById: () => null };
  require("../assets/js/astro-common.js");
  assert.match(globalThis.Astro.t("2026-12-02T15:00:00Z"), /18:00/);
  delete global.document;
});
test("eclipse page: countdown timer is not duplicated and empty results are handled", () => {
  const app = fs.readFileSync("eclipse/eclipse-app.js", "utf8");
  assert.match(app, /stop\(\); if \(S\.cd\) \{ clearInterval\(S\.cd\); S\.cd = null; \}/);
  assert.match(app, /function none\(msg\)/);
  assert.match(app, /if \(!S\.frames\.length\) return;/);
});
test("place picker: a refused GPS request returns to the previous city and keeps the reason visible", () => {
  const src = fs.readFileSync("assets/js/astro-common.js", "utf8");
  assert.match(src, /const back = last && last !== MyLocation\.KEY && places\[last\] \? last : fallback;/);
  assert.match(src, /notice = err\.message/);
  assert.match(src, /s\.textContent = msg \+ \(notice \? "\\n⚠️ " \+ notice : ""\);/);
});
test("location refusal message explains how to allow it on an iPhone", () => {
  const ML = require("../src/platform/geo/my-location.js");
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }, configurable: true });
  try { assert.match(ML.errorText({ code: 1 }), /مواقع Safari/); } finally { if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator; }
  assert.doesNotMatch(ML.errorText({ code: 1 }), /مواقع Safari/);
});
test("camera guide arrow follows the target ON THE SCREEN, including when the phone is tilted (roll)", () => {
  const V = require("../src/services/sky/ar-view.js");
  let n = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const pose = { alt: rnd() * 80, az: rnd() * 360, roll: (rnd() - 0.5) * 120 }, t = { alt: rnd() * 85 + 2, az: rnd() * 360 };
    const q = V.project(t.alt, t.az, 400, 800, pose, 60), a = AG.screenAim(pose, t, 3);
    if (!q || a.angle === null || AG.sep(pose.alt, pose.az, t.alt, t.az) > 70) continue;
    const d = Math.abs(((Math.atan2(q.y - 400, q.x - 200) - a.angle) * 180 / Math.PI + 540) % 360 - 180);
    assert.ok(d < 1, "arrow off by " + d.toFixed(1) + "°"); n++;
  }
  assert.ok(n > 1000);
  // Phone rolled 90°: a target to the east appears "up" on the screen, not "right".
  assert.equal(AG.screenAim({ alt: 30, az: 100, roll: 90 }, { alt: 30, az: 120 }, 3).action, "up");
  assert.equal(AG.screenAim({ alt: 30, az: 100, roll: 0 }, { alt: 30, az: 120 }, 3).action, "right");
  // Behind the observer: falls back to turning.
  assert.equal(AG.screenAim({ alt: 20, az: 0, roll: 0 }, { alt: 20, az: 170 }, 3).action, "right");
  assert.equal(AG.screenAim({ alt: 20, az: 0, roll: 0 }, { alt: 20, az: 190 }, 3).action, "left");
});
test("focus mode hides clutter while aiming and the info panel waits until the target is reached", () => {
  const sky = fs.readFileSync("sky/sky-app.js", "utf8");
  assert.match(sky, /if \(!F\) S\.cons\.forEach\(/);
  assert.match(sky, /if \(!AR\.idOn \|\| AR\.focus\) \{ el\.hidden = true;/);
  assert.match(sky, /AR\.focus = !!target && g\.step >= 4 && g\.action !== "done";/);
});
test("iPhone does not auto-zoom: form fields on astronomy pages are at least 16px", () => {
  for (const f of ["assets/css/astro.css", "sky/index.html", "moon/index.html"]) assert.match(fs.readFileSync(f, "utf8"), /body\.app-skin select,body\.app-skin input:not\(\[type=checkbox\]\)[^{]*\{font-size:16px!important\}/, f);
});
test("calibration: unreasonable offsets are rejected and stored ones expire (owner saw a constant 'down' arrow)", () => {
  const DP = require("../src/services/sky/device-pose.js");
  assert.equal(DP.checkCalibration({ d_alt: 3, d_az: 10, d_roll: 2 }, true).ok, true);
  assert.equal(DP.checkCalibration({ d_alt: 25, d_az: 0, d_roll: 0 }, true).ok, false);
  assert.equal(DP.checkCalibration({ d_alt: 0, d_az: 0, d_roll: 40 }, true).ok, false);
  assert.equal(DP.checkCalibration({ d_alt: 0, d_az: 90, d_roll: 0 }, true).ok, false);
  assert.equal(DP.checkCalibration({ d_alt: 0, d_az: 90, d_roll: 0 }, false).ok, true, "no north reference: any azimuth correction allowed");
  const now = Date.parse("2026-12-02T02:00:00Z");
  assert.equal(DP.restoreCalibration({ d_alt: 2, d_az: 5, d_roll: 0, t: now - 10 * 60000 }, now).d_alt, 2);
  assert.equal(DP.restoreCalibration({ d_alt: 2, d_az: 5, d_roll: 0, t: now - 31 * 60000 }, now), null, "expires after 30 min");
  assert.equal(DP.restoreCalibration({ d_alt: 2, d_az: 5, d_roll: 0 }, now), null, "old format without a time is dropped");
  assert.equal(DP.restoreCalibration({ d_alt: 40, d_az: 0, d_roll: 0, t: now }, now), null, "unreasonable stored value dropped");
  const sky = fs.readFileSync("sky/sky-app.js", "utf8");
  assert.match(sky, /DevicePose\.restoreCalibration\(JSON\.parse\(localStorage\.getItem\("marsed\.sky\.calib"\)/);
  assert.match(sky, /chk2 = DevicePose\.checkCalibration\(cand, AR\.hasCompass\)/, "plate-solve result checked before it is applied");
  assert.match(sky, /id=\\"gCalReset\\">إلغاء المعايرة/);
});
