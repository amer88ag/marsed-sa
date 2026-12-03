"use strict";
// دليل السماء: catalogue, astronomy engine, magnetic declination, phone pose, star matching, page wiring.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const E = require("../src/services/sky/sky-engine.js");
const A = E.Astronomy;
const MD = require("../src/services/sky/magnetic-declination.js");
const DP = require("../src/services/sky/device-pose.js");
const SM = require("../src/services/sky/star-match.js");
const AV = require("../src/services/sky/ar-view.js");
const WMM = JSON.parse(fs.readFileSync("vendor/wmm/2025/wmm-2025.json", "utf8"));
const DOC = JSON.parse(fs.readFileSync("data/sky/stars.json", "utf8"));
const NAMES = JSON.parse(fs.readFileSync("config/sky-names-ar.json", "utf8"));
const CONS = JSON.parse(fs.readFileSync("data/sky/constellations.json", "utf8"));
const CAT = E.loadCatalog(DOC);
const hip = (h) => CAT.find((s) => s.hip === h);
const SITES = { abha: [18.2164, 42.5053, 2200], riyadh: [24.7136, 46.6753, 600], tabuk: [28.3838, 36.5662, 770], dammam: [26.4207, 50.0888, 10], jazan: [16.8892, 42.5511, 10] };

// ---------- catalogue ----------
test("catalogue: naked-eye HYG subset with licence, sane values and Arabic names", () => {
  assert.ok(DOC.count > 8000 && DOC.count < 9500, "≈ 8,900 stars to V 6.5");
  assert.equal(DOC.source.license, "CC BY-SA 4.0");
  assert.match(DOC.source.attribution, /CC BY-SA 4\.0/);
  assert.equal(CONS.source.license, "BSD-3-Clause");
  assert.ok(CAT.every((s) => s.mag <= 6.5 && Math.abs(s.dec) <= 90 && s.ra >= 0 && s.ra < 360));
  const sirius = hip(32349);
  assert.equal(sirius.name_ar, "الشعرى اليمانية");
  assert.equal(sirius.dist_ly, 8.6);
  assert.equal(hip(30438).name_ar, "سهيل");
  assert.equal(CAT[0].hip, 32349, "sorted brightest first");
  for (const h of Object.keys(NAMES.stars)) assert.ok(hip(Number(h)), "Arabic name for a star in the catalogue: HIP " + h);
  assert.equal(Object.keys(NAMES.constellations).length, 88);
  assert.equal(NAMES.constellations.Vel, "الشراع");
  assert.ok(CAT.filter((s) => s.mag < 2.3).every((s) => s.hip), "no duplicated companion rows among bright stars");
  assert.equal(hip(24608).multiple, 2, "Capella keeps its multiple-system count");
});

test("licence files and attribution for redistributed data are in the repository", () => {
  const hyg = fs.readFileSync("data/sky/LICENSE-HYG.md", "utf8"), bsd = fs.readFileSync("data/sky/LICENSE-d3-celestial.txt", "utf8"), readme = fs.readFileSync("data/sky/README.md", "utf8");
  assert.match(hyg, /CC BY-SA 4\.0/); assert.match(hyg, /creativecommons\.org\/licenses\/by-sa\/4\.0/); assert.match(hyg, /Changes made/);
  assert.match(bsd, /Copyright \(c\) 2015, Olaf Frohn/); assert.match(bsd, /Redistribution and use in source and binary forms/);
  assert.match(readme, /IMO Meteor Shower Calendar 2026/);
  assert.match(fs.readFileSync("vendor/astronomy-engine/2.1.19/LICENSE", "utf8"), /MIT License[\s\S]*Don Cross/);
  const page = fs.readFileSync("sky/index.html", "utf8");
  assert.match(page, /creativecommons\.org\/licenses\/by-sa\/4\.0/); assert.match(page, /www\.imo\.net/);
});

test("unknown distance stays null, never 0 or 100000 pc converted", () => {
  assert.ok(CAT.every((s) => s.dist_ly === null || (s.dist_ly > 0 && s.dist_ly < 326156)));
});

// ---------- positions ----------
test("J2000→horizon matrix agrees with Astronomy.Horizon of-date path (< 1″)", () => {
  const obs = E.observer(...SITES.abha), fr = E.frame(new Date("2026-12-01T20:00:00Z"), obs);
  let worst = 0;
  for (const s of CAT.slice(0, 200)) {
    const m = E.starHorizontal(fr, s);
    const v = A.RotateVector(A.Rotation_EQJ_EQD(fr.time), new A.Vector(s.v[0], s.v[1], s.v[2], fr.time));
    const eq = A.EquatorFromVector(v), h = A.Horizon(fr.time, obs, eq.ra, eq.dec, "normal");
    if (h.altitude > 1) worst = Math.max(worst, E.separation(m.alt, m.az, h.altitude, h.azimuth) * 3600);
  }
  assert.ok(worst < 1, "worst " + worst + "″");
});

test("Meeus example 13.b (Venus from USNO, 1987-04-10 19:21 UT): alt 15.12°, az 248.03° from north", () => {
  const obs = new A.Observer(38 + 55 / 60 + 17 / 3600, -(77 + 3 / 60 + 56 / 3600), 0);
  const ra = (23 + 9 / 60 + 16.641 / 3600), dec = -(6 + 43 / 60 + 11.61 / 3600);
  const h = A.Horizon(A.MakeTime(new Date(Date.UTC(1987, 3, 10, 19, 21, 0))), obs, ra, dec, null);
  assert.ok(Math.abs(h.altitude - 15.1249) < 0.01, "alt " + h.altitude);
  assert.ok(Math.abs(h.azimuth - 248.0337) < 0.01, "az " + h.azimuth);
});

test("Polaris sits ≈ at the latitude altitude, due north, across the Kingdom", () => {
  for (const [name, [la, lo, el]] of Object.entries(SITES)) {
    const p = E.starHorizontal(E.frame(new Date("2026-12-01T19:00:00Z"), E.observer(la, lo, el)), hip(11767));
    assert.ok(Math.abs(p.alt - la) < 1.0, name + " alt " + p.alt);
    assert.ok(p.az > 357 || p.az < 3, name + " az " + p.az);
  }
});

test("Sirius transit altitude from Riyadh = 90 − φ + δ, due south at transit", () => {
  const obs = E.observer(...SITES.riyadh), rs = E.starRiseSet(hip(32349), obs, new Date("2026-12-01T12:00:00Z"));
  assert.ok(Math.abs(rs.transit_alt - (90 - 24.7136 - 16.7161)) < 0.1, String(rs.transit_alt));
  assert.ok(rs.rise < rs.transit && rs.transit < rs.set, "rise < transit < set");
  const atTransit = E.starHorizontal(E.frame(new Date(rs.transit), obs), hip(32349));
  assert.ok(Math.abs(atTransit.az - 180) < 0.5, "az at transit " + atTransit.az);
});

test("east/west: a star rises in the east and sets in the west", () => {
  const obs = E.observer(...SITES.abha), s = hip(21421), rs = E.starRiseSet(s, obs, new Date("2026-12-01T09:00:00Z"));
  const r = E.starHorizontal(E.frame(new Date(rs.rise), obs), s), st = E.starHorizontal(E.frame(new Date(rs.set), obs), s);
  assert.ok(r.az > 45 && r.az < 135, "rise az " + r.az); assert.ok(st.az > 225 && st.az < 315, "set az " + st.az);
  assert.ok(Math.abs(r.alt) < 0.7 && Math.abs(st.alt) < 0.7, "rise/set at the refracted horizon");
});

test("circumpolar and never-rising stars depend on latitude", () => {
  const d = new Date("2026-12-01T18:00:00Z");
  assert.equal(E.starRiseSet(hip(11767), E.observer(...SITES.abha), d).circumpolar, true);
  assert.equal(E.starRiseSet(hip(30438), E.observer(...SITES.tabuk), d).never_rises, false, "Canopus (سهيل) rises in Tabuk");
  assert.equal(E.starRiseSet(hip(30438), E.observer(40, 0, 0), d).never_rises, true, "but not at 40°N");
  // Acrux (dec −63.1°) rises only south of ≈ 26.9°N: seen from Jazan, never from Tabuk.
  assert.equal(E.starRiseSet(hip(60718), E.observer(...SITES.jazan), d).never_rises, false, "Acrux rises at Jazan 16.9°N");
  assert.equal(E.starRiseSet(hip(60718), E.observer(...SITES.tabuk), d).never_rises, true, "Acrux never rises at Tabuk 28.4°N");
});

test("planets, Moon and night window are computed and labelled", () => {
  const obs = E.observer(...SITES.abha), fr = E.frame(new Date("2026-12-01T20:00:00Z"), obs);
  const pl = E.planets(fr);
  assert.deepEqual(pl.map((p) => p.name_ar), ["عطارد", "الزهرة", "المريخ", "المشتري", "زحل", "أورانوس", "نبتون"]);
  assert.ok(pl.every((p) => p.kind === "planet" && isFinite(p.alt) && isFinite(p.az)));
  assert.ok(pl.find((p) => p.id === "Venus").mag < -3.5, "Venus is brilliant");
  const m = E.moon(fr); assert.ok(m.illumination >= 0 && m.illumination <= 1); assert.ok(m.phase_ar);
  const ph = E.nextMoonPhases(new Date("2026-01-01T00:00:00Z"), 4);
  assert.equal(ph.find((x) => x.phase === 180).date.slice(0, 10), "2026-01-03", "full Moon on 3 Jan 2026");
  const nw = E.nightWindow(obs, new Date("2026-12-01T09:00:00Z"));
  assert.ok(nw.sunset < nw.dusk_astronomical && nw.dusk_astronomical < nw.dawn_astronomical && nw.dawn_astronomical < nw.sunrise);
});

test("meteor-shower peaks computed from λ☉ match the IMO 2026 calendar dates (±1 day)", () => {
  const peaks = Object.fromEntries(E.meteorPeaks(new Date("2026-01-01T00:00:00Z")).map((m) => [m.code, m]));
  const want = { QUA: "2026-01-03", LYR: "2026-04-22", ETA: "2026-05-06", SDA: "2026-07-31", PER: "2026-08-13", ORI: "2026-10-21", LEO: "2026-11-17", GEM: "2026-12-14", URS: "2026-12-22" };
  for (const [k, d] of Object.entries(want)) assert.ok(Math.abs(Date.parse(peaks[k].peak) - Date.parse(d + "T12:00:00Z")) < 1.5 * 86400000, k + " " + peaks[k].peak);
  assert.ok(peaks.PER.moon_illumination < 0.05, "Perseids 2026 with a new Moon");
  assert.match(E.METEOR_SOURCE, /IMO Meteor Shower Calendar 2026/);
});

// ---------- visibility ----------
test("visibility is never claimed just for being above the horizon", () => {
  const night = E.skyConditions({ bortle: 4, sunAlt: -30, moon: { alt: -10, illumination: 0 }, cloud: null });
  assert.equal(E.visibility(-1.4, 40, night).id, "visible");
  assert.equal(E.visibility(-1.4, -2, night).id, "below_horizon");
  assert.equal(E.visibility(-1.4, 3, night).id, "too_low");
  assert.equal(E.visibility(6.4, 60, night).id, "needs_dark_sky", "a 6.4 star from a Bortle-4 site");
  const dark = E.skyConditions({ bortle: 1, sunAlt: -30, moon: null, cloud: null });
  assert.notEqual(E.visibility(6.4, 60, dark).id, "needs_dark_sky");
  const day = E.skyConditions({ bortle: 1, sunAlt: 20, moon: null, cloud: null });
  assert.notEqual(E.visibility(0.5, 60, day).id, "visible", "no stars by day");
  const cloudy = E.skyConditions({ bortle: 1, sunAlt: -30, moon: null, cloud: 95 });
  assert.equal(E.visibility(-1.4, 50, cloudy).id, "clouded");
  const moonlit = E.skyConditions({ bortle: 2, sunAlt: -30, moon: { alt: 40, illumination: 1 }, cloud: null });
  assert.ok(moonlit.limit_mag < dark.limit_mag - 1, "a full Moon above the horizon hides faint stars");
  assert.ok(E.visibility(2, 10, night).mag_eff > E.visibility(2, 80, night).mag_eff, "extinction near the horizon");
});

test("temperature from B−V is an estimate within range, null outside", () => {
  assert.ok(Math.abs(E.temperatureFromBV(0.65) - 5800) < 300, "Sun-like ≈ 5,800 K");
  assert.equal(E.temperatureFromBV(null), null);
  assert.equal(E.temperatureFromBV(3), null);
  assert.equal(E.colorInfo({ spect: "M1: comp", ci: 0.795 }).cls, "G", "composite spectra use B−V, not the first letter");
});

// ---------- names & search ----------
test("Arabic names: traditional when curated, otherwise systematic, never invented", () => {
  assert.deepEqual(E.arabicName(hip(91262), NAMES), { text: "النسر الواقع", kind: "traditional" });
  const acrux = E.arabicName(hip(60718), NAMES);
  assert.equal(acrux.kind, "designation"); assert.equal(acrux.text, "ألفا 1 الصليب الجنوبي", "α¹ Crucis (HYG bayer Alp1)");
  assert.equal(E.scientificName(hip(32349)), "α CMa");
});

test("search: Arabic spelling variants and international names", () => {
  const idx = E.searchIndex(CAT, NAMES);
  assert.equal(E.search(idx, "الشعري اليمانيه", 1)[0].hip, 32349, "ى/ي and ة/ه folded");
  assert.equal(E.search(idx, "سهيل", 1)[0].hip, 30438);
  assert.equal(E.search(idx, "Vega", 1)[0].hip, 91262);
  assert.equal(E.search(idx, "النَّسْر الواقع", 1)[0].hip, 91262, "diacritics ignored");
  assert.equal(E.search(idx, "α ori", 3)[0].hip, 27989);
  assert.equal(E.search(idx, "زززز").length, 0);
});

// ---------- magnetic declination ----------
test("WMM2025 evaluator reproduces all 12 official NOAA test values (±0.01°)", () => {
  const dy = (y) => { const Y = Math.floor(y), s = Date.UTC(Y, 0, 1), e = Date.UTC(Y + 1, 0, 1); return new Date(s + (y - Y) * (e - s)); };
  const T = [[2025.0, 0, 80, 0, 1.28], [2025.0, 0, 0, 120, -0.16], [2025.0, 0, -80, 240, 68.78], [2025.0, 100, 80, 0, 0.85], [2025.0, 100, 0, 120, -0.15], [2025.0, 100, -80, 240, 68.21],
    [2027.5, 0, 80, 0, 2.59], [2027.5, 0, 0, 120, -0.24], [2027.5, 0, -80, 240, 68.49], [2027.5, 100, 80, 0, 2.16], [2027.5, 100, 0, 120, -0.23], [2027.5, 100, -80, 240, 67.93]];
  for (const [y, h, la, lo, want] of T) {
    const r = MD.compute(WMM, la, lo, h, dy(y));
    assert.ok(Math.abs(r.declination_deg - want) <= 0.006, `${y} ${la},${lo}@${h}: ${r.declination_deg}`);
    assert.equal(r.valid, true);
  }
  const abha = MD.compute(WMM, 18.2164, 42.5053, 0, new Date("2026-12-01")).declination_deg;
  assert.ok(abha > 2 && abha < 4, "Abha ≈ 2.8° E");
  assert.equal(MD.compute(WMM, 18, 42, 0, new Date("2031-01-01")).valid, false, "outside 2024-11 … 2029-11 is flagged");
  assert.equal(MD.toTrue(358, 3), 1);
});

// ---------- phone pose & camera geometry ----------
test("phone pose: compass directions and tilt", () => {
  const north = DP.pose(0, 90, 0, 0, 0), east = DP.pose(270, 90, 0, 0, 0), south = DP.pose(180, 90, 0, 0, 0), west = DP.pose(90, 90, 0, 0, 0);
  assert.ok(Math.abs(north.az - 0) < 1e-6 || Math.abs(north.az - 360) < 1e-6); assert.ok(Math.abs(east.az - 90) < 1e-6);
  assert.ok(Math.abs(south.az - 180) < 1e-6); assert.ok(Math.abs(west.az - 270) < 1e-6);
  assert.ok(Math.abs(DP.pose(270, 120, 0, 0, 0).alt - 30) < 1e-6, "tilting back raises the camera");
  assert.ok(Math.abs(DP.pose(180, 90, 0, 0, 2.8).az - 182.8) < 1e-6, "declination added to a magnetic heading");
  assert.ok(Math.abs(DP.pose(0, 90, 0, 0, 0).roll) < 1e-6);
  const off = DP.iosOffset(10, 90, 0, 100); // iOS reports 100° while raw (arbitrary alpha) says 350°
  assert.ok(Math.abs(off - 110) < 1e-6);
  assert.equal(DP.iosOffset(0, 0, 0, NaN), null);
  assert.deepEqual(DP.calibrate({ alt: 10, az: 355 }, { alt: 12, az: 5 }), { d_az: 10, d_alt: 2 });
  assert.equal(Math.round(DP.smoothAngle(359, 1, 0.5)), 0, "smoothing across north");
});

test("camera overlay: screen-up is up and screen-right is right for any phone orientation (250+ random poses)", () => {
  const D2R = Math.PI / 180, apply = (R, v) => [0, 1, 2].map((i) => R[i][0] * v[0] + R[i][1] * v[1] + R[i][2] * v[2]);
  const nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, toAA = (v) => ({ alt: Math.asin(v[2]) / D2R, az: ((Math.atan2(v[0], v[1]) / D2R) + 360) % 360 });
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let n = 0;
  for (let k = 0; k < 400; k++) {
    const a = rnd() * 360, b = rnd() * 160 - 70, g = rnd() * 160 - 80, scr = [0, 90, 270][k % 3];
    const pose = DP.pose(a, b, g, scr, 0); if (Math.abs(pose.alt) > 80) continue;
    const R = DP.matrix(a, b, g), t = scr * D2R, f = apply(R, [0, 0, -1]);
    const up = apply(R, [Math.sin(t), Math.cos(t), 0]), right = apply(R, [Math.cos(t), -Math.sin(t), 0]);
    const U = toAA(nrm(f.map((x, i) => x + 0.05 * up[i]))), Rt = toAA(nrm(f.map((x, i) => x + 0.05 * right[i])));
    const qu = AV.project(U.alt, U.az, 400, 800, pose, 60), qr = AV.project(Rt.alt, Rt.az, 400, 800, pose, 60);
    assert.ok(Math.abs(qu.x - 200) < 0.5 && qu.y < 400, "up " + JSON.stringify([a, b, g, scr]));
    assert.ok(qr.x > 200 && Math.abs(qr.y - 400) < 0.5, "right " + JSON.stringify([a, b, g, scr]));
    const back = AV.unproject(qu.x, qu.y, 400, 800, pose, 60);
    assert.ok(E.separation(back.alt, back.az, U.alt, U.az) < 1e-4, "round trip");
    n++;
  }
  assert.ok(n > 250, "poses tested: " + n);
});

test("guide text turns toward the target", () => {
  assert.match(E.guide(30, 93, 12, 158).text, /استدر يميناً 65° ثم اخفض الهاتف 18°/);
  assert.match(E.guide(10, 10, 10, 350).text, /استدر يساراً 20°/);
  assert.equal(E.guide(40, 100, 41, 101).on_target, true);
  assert.equal(E.compassAr(181), "الجنوب");
});

// ---------- star matching (plate solving) ----------
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function syntheticSky(truePose, trueFov, W, H, seed) {
  const r = rng(seed), g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const obs = E.observer(...SITES.abha), fr = E.frame(new Date("2026-12-01T20:00:00Z"), obs), hor = CAT.map((s) => E.starHorizontal(fr, s));
  const img = new Float32Array(W * H); for (let i = 0; i < img.length; i++) img[i] = 25 + 5 * g();
  const stamp = (x, y, amp) => { for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const X = Math.round(x) + dx, Y = Math.round(y) + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; img[Y * W + X] += amp * Math.exp(-((X - x) ** 2 + (Y - y) ** 2) / (2 * 1.3 * 1.3)); } };
  for (let i = 0; i < CAT.length && CAT[i].mag <= 4.5; i++) { const h = hor[i]; if (h.alt < 3) continue; const q = AV.project(h.alt, h.az, W, H, truePose, trueFov); if (q && q.x > 2 && q.y > 2 && q.x < W - 2 && q.y < H - 2) stamp(q.x, q.y, 200 * Math.pow(10, -0.4 * (CAT[i].mag - 1))); }
  for (let k = 0; k < 6; k++) stamp(r() * W, r() * H, 120); // satellites, aircraft, hot pixels
  return { img, hor };
}

test("star matching recovers heading, tilt, roll and field of view from a synthetic frame", () => {
  const W = 480, H = 800, truth = { alt: 40, az: 150, roll: -10 }, trueFov = 62;
  const { img, hor } = syntheticSky(truth, trueFov, W, H, 3);
  const det = SM.detect(img, W, H, {});
  let pose = { alt: truth.alt + 3, az: truth.az - 8, roll: truth.roll - 4 }, fov = 58, c = null;
  for (let it = 0; it < 3; it++) {
    const pred = [];
    for (let i = 0; i < CAT.length && CAT[i].mag <= 4; i++) { const h = hor[i]; if (h.alt < 3) continue; const q = AV.project(h.alt, h.az, W, H, pose, fov); if (q && q.x > 0 && q.y > 0 && q.x < W && q.y < H) pred.push({ x: q.x, y: q.y, id: i, mag: CAT[i].mag }); }
    const r = SM.solve(pred, det.sources, { tolerance: it ? 4 : 7, maxRotationDeg: 25 });
    assert.ok(r.ok, "solve pass " + it + ": " + r.reason);
    c = AV.correct(r.transform, pose, W, H, fov); pose = c.pose; fov = c.fov;
  }
  assert.ok(E.separation(pose.alt, pose.az, truth.alt, truth.az) < 0.1, "pointing " + JSON.stringify(pose));
  assert.ok(Math.abs(pose.roll - truth.roll) < 0.5, "roll " + pose.roll);
  assert.ok(Math.abs(fov - trueFov) < 0.5, "fov " + fov);
});

test("star matching refuses when there is nothing to match (no invented solution)", () => {
  const W = 320, H = 480, r = rng(5), img = new Float32Array(W * H);
  for (let i = 0; i < img.length; i++) img[i] = 30 + 4 * Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const pred = Array.from({ length: 20 }, (_, i) => ({ x: r() * W, y: r() * H, id: i, mag: 2 }));
  const res = SM.solve(pred, SM.detect(img, W, H, {}).sources, {});
  assert.equal(res.ok, false);
  // Random fields must not produce a "match" (significance test): 0 false positives in 200 fields.
  let fp = 0;
  for (let sd = 1; sd <= 200; sd++) { const q = rng(sd); const P = Array.from({ length: 20 }, (_, i) => ({ x: q() * W, y: q() * H, id: i, mag: 1 + i * 0.1 })); const D = Array.from({ length: 20 }, () => ({ x: q() * W, y: q() * H, flux: 1 })); if (SM.solve(P, D, { maxRotationDeg: 25, tolerance: 7 }).ok) fp++; }
  assert.equal(fp, 0, "false positives in random fields");
  const rotated = SM.solve(pred, pred.map((p) => ({ x: W - p.x, y: H - p.y, flux: 1 })), { maxRotationDeg: 25 });
  assert.equal(rotated.ok, false, "a 180° rotation is outside the allowed range");
});

// ---------- page ----------
test("page wiring: astronomy section, offline cache, sources, no keys", () => {
  const html = fs.readFileSync("sky/index.html", "utf8"), app = fs.readFileSync("sky/sky-app.js", "utf8"), sw = fs.readFileSync("sky/sw.js", "utf8");
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) assert.ok(fs.existsSync(require("path").join("sky", m[1])), m[1]);
  for (const m of sw.matchAll(/"(\.\.?\/[^"]*)"/g)) { const p = require("path").join("sky", m[1]); assert.ok(m[1] === "./" || fs.existsSync(p), "cached asset exists: " + m[1]); }
  assert.match(html, /href="\.\.\/sat-radar\/">الأقمار الصناعية/);
  assert.match(fs.readFileSync("sat-radar/index.html", "utf8"), /href="\.\.\/sky\/"/);
  assert.match(fs.readFileSync("assets/js/app-shell.js", "utf8"), /slug: "sat-radar", label: "الفلك".*also: \["sky", "moon", "night", "hilal", "eclipse", "calendar", "compass"\]/);
  assert.match(html, /CC BY-SA 4\.0/); assert.match(html, /BSD-3/); assert.match(html, /MIT/); assert.match(html, /WMM2025/);
  assert.doesNotMatch(html + app, /api[_-]?key|apikey|secret|token=/i);
  assert.match(app, /requestPermission/, "iOS motion permission asked on tap");
  assert.doesNotMatch(app, /getCurrentPosition/, "location only through MyLocation (rounded, opt-in)");
  assert.match(app, /navigator\.serviceWorker\.register\("sw\.js", \{ scope: "\.\/" \}\)/, "service worker limited to /sky/");
  assert.match(sw, /origin !== self\.location\.origin\) return/, "cross-origin requests are not cached");
});

// ---------- privacy (location and network) ----------
test("privacy: device location is rounded to 0.1° (≈ 11 km) and the old 2-decimal helper is gone", () => {
  const ML = require("../src/platform/geo/my-location.js");
  const p = ML.place(18.223, 42.567);
  assert.deepEqual([p.lat, p.lon], [18.2, 42.6]);
  assert.equal(ML.round2, undefined, "no helper whose name says 2 decimals");
  assert.equal(ML.round1(-33.87), -33.9);
  const places = require("../src/platform/geo/cities.js").placesFor("asir");
  assert.match(ML.label({ lat: 18.2, lon: 42.5 }, places), /في منطقة أبها/, "no km precision claimed below the rounding");
  assert.doesNotMatch(ML.label({ lat: 18.2, lon: 42.5 }, places), /\(\d+ كم\)/);
});

test("privacy: reopening a page never requests GPS by itself (the GPS choice is not restored)", () => {
  for (const f of ["sky/sky-app.js", "moon/moon-app.js"]) {
    const src = fs.readFileSync(f, "utf8");
    assert.match(src, /sel\.value = saved && saved !== MyLocation\.KEY && places\[saved\] \? saved :/, f + ": a saved 'here' falls back to a city");
    assert.doesNotMatch(src, /getCurrentPosition|watchPosition/, f + ": location only through MyLocation.request");
    // MyLocation.request is reached only from the place chooser (user action) …
    const calls = src.match(/MyLocation\.request\(/g) || [];
    assert.equal(calls.length, 1, f + ": one call site");
    assert.match(src, /if \(v === MyLocation\.KEY\) \{[^]*?MyLocation\.request\(/, f + ": … inside the 'موقعي الحالي' branch");
    assert.doesNotMatch(src, /localStorage\.setItem\([^)]*\b(lat|lon)\b/, f + ": coordinates are never stored");
  }
});

test("privacy: no cloud request (and so no location sent) until the user ticks the option", () => {
  const html = fs.readFileSync("sky/index.html", "utf8"), src = fs.readFileSync("sky/sky-app.js", "utf8");
  const box = html.match(/<input id="cloudOptIn"[^>]*>/);
  assert.ok(box, "opt-in checkbox exists"); assert.doesNotMatch(box[0], /checked/, "unticked by default");
  assert.match(html, /يرسل موقعاً تقريبياً بدقة نحو 11 كم/, "the page says what is sent");
  const fn = src.slice(src.indexOf("function fetchCloud()"), src.indexOf("// ---------- computation"));
  assert.match(fn, /\|\| !\$\("cloudOptIn"\)\.checked\) return;/, "returns before any request when unticked");
  assert.match(fn, /MyLocation\.round1\(S\.place\.lat\)/, "coarse coordinates even for cities and manual entry");
  assert.ok(fn.indexOf("cloudOptIn") < fn.indexOf("HttpClient.request"), "the check comes first");
  assert.equal((src.match(/HttpClient\.request\(/g) || []).length, 1, "the cloud lookup is the only network call with a location");
  assert.doesNotMatch(src, /localStorage\.setItem\("marsed\.sky\.cloud/, "the opt-in is not remembered");
});

test("search finds Polaris by its common names and lists constellation members by brightness (owner asked «الدب القطبي»)", () => {
  global.Astronomy = global.Astronomy || require("../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js");
  const E = require("../src/services/sky/sky-engine.js"), fs = require("node:fs");
  const S = E.loadCatalog(JSON.parse(fs.readFileSync("data/sky/stars.json"))), names = JSON.parse(fs.readFileSync("config/sky-names-ar.json")), idx = E.searchIndex(S, names);
  const first = q => (E.search(idx, q, 3)[0] || {}).name_en;
  for (const q of ["النجم القطبي", "نجم القطب", "القطبي", "نجم الشمال", "الدب القطبي", "الدب الأصغر", "Polaris", "North Star"]) assert.equal(first(q), "Polaris", q);
  const big = E.search(idx, "بنات نعش", 10).map(s => s.name_en);
  for (const n of ["Dubhe", "Merak", "Alioth", "Mizar", "Alkaid"]) assert.ok(big.includes(n), n);
  assert.equal(first("سهيل"), "Canopus", "existing names unaffected");
  // Aliases are search-only: the displayed name stays the curated one.
  assert.equal(E.arabicName(S.find(s => s.name_en === "Polaris"), names).text, "الجدي (نجم القطب)");
  // The note's facts: < 1° from the pole; altitude ≈ latitude (Abha ~18°).
  const p = S.find(s => s.name_en === "Polaris");
  assert.ok(90 - E.starHorizontal(E.frame(new Date("2026-12-03T01:00:00Z"), E.observer(89.999, 0, 0)), p).alt < 1);
  const abha = E.starHorizontal(E.frame(new Date("2026-12-03T01:00:00Z"), E.observer(18.2164, 42.5053, 0)), p).alt;
  assert.ok(Math.abs(abha - 18.2) < 1, String(abha));
  assert.match(names.notes["11767"], /المراق/);
  assert.match(fs.readFileSync("sky/sky-app.js", "utf8"), /S\.names\.notes\[String\(o\.s\.hip\)\]/);
});
