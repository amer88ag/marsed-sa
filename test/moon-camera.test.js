"use strict";
// كاميرا القمر: lunar facts, eclipses, data provenance, disk detection & map matching, photo log, camera controls, page wiring.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const A = require("../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js");
const MA = require("../src/services/moon/moon-astro.js");
const MM = require("../src/services/moon/moon-match.js");
const PL = require("../src/services/moon/photo-log.js");
const CC = require("../src/services/moon/camera-controls.js");
const FEAT = JSON.parse(fs.readFileSync("data/moon/features.json", "utf8"));
const NAMES = JSON.parse(fs.readFileSync("config/moon-names-ar.json", "utf8"));
const LAND = JSON.parse(fs.readFileSync("config/moon-landings.json", "utf8"));
const FEATS = FEAT.features.map((r) => Object.fromEntries(FEAT.columns.map((c, i) => [c, r[i]])));
const byName = (n) => FEATS.find((f) => f.name === n);
// 512×256 grey version of the NASA SVS LROC mosaic (data/moon/lroc_color_poles_2k.jpg, resampled; for tests only).
const MAP = { w: 512, h: 256, data: fs.readFileSync("test-support/moon-albedo-512x256.gray") };
const ABHA = new A.Observer(18.2164, 42.5053, 2200);

// ---------- facts ----------
test("phase, illumination, age and sub-solar point follow the lunar cycle", () => {
  const full = MA.info(new Date("2026-12-24T01:28:00Z"), ABHA), fq = MA.info(new Date("2026-12-17T05:43:00Z"), ABHA), lq = MA.info(new Date("2026-12-01T06:09:00Z"), ABHA), nm = MA.info(new Date("2026-12-09T00:52:00Z"), ABHA);
  assert.equal(full.phase_ar, "بدر"); assert.ok(full.illumination > 0.995);
  assert.equal(fq.phase_ar, "تربيع أول"); assert.ok(Math.abs(fq.illumination - 0.5) < 0.02);
  assert.equal(lq.phase_ar, "تربيع ثانٍ"); assert.ok(nm.illumination < 0.01);
  assert.ok(Math.abs(full.subsolar.lon) < 8, "sub-solar ≈ 0° at full Moon");
  assert.ok(Math.abs(fq.subsolar.lon - 90) < 10, "≈ +90° at first quarter (Mare Crisium side lit)");
  assert.ok(Math.abs(lq.subsolar.lon + 90) < 10, "≈ −90° at last quarter");
  assert.ok(Math.abs(full.age_days - 14.8) < 0.8, "full Moon ≈ 14.8 days old: " + full.age_days);
  for (const i of [full, fq, lq]) assert.ok(Math.abs(i.subsolar.frame_shift_deg) < 1, "IAU frame agrees with Astronomy Engine libration");
});

test("distance and apparent diameter are consistent (perigee full Moon of 24 Dec 2026 is larger)", () => {
  const near = MA.info(new Date("2026-12-24T01:28:00Z"), ABHA), far = MA.info(new Date("2026-12-09T00:52:00Z"), ABHA);
  assert.ok(near.dist_km < 360000 && far.dist_km > 400000, near.dist_km + " / " + far.dist_km);
  assert.ok(near.diam_deg > far.diam_deg);
  for (const i of [near, far]) assert.ok(Math.abs(i.diam_deg - 2 * Math.asin(1737.4 / i.dist_km) * 180 / Math.PI) < 1e-9);
  assert.ok(near.diam_deg * 60 > 33 && near.diam_deg * 60 < 34.5, "≈ 33.8′");
});

test("rise, transit and set; altitude at transit and the next hours' path", () => {
  const rs = MA.riseSet(ABHA, new Date("2026-12-01T20:00:00Z"));
  assert.ok(rs.rise && rs.set && rs.transit);
  const tr = MA.info(new Date(rs.transit), ABHA);
  assert.ok(Math.abs(tr.az - 180) < 1.5, "due south at transit: " + tr.az);
  assert.ok(Math.abs(tr.alt - rs.transit_alt) < 0.05);
  const p = MA.path(ABHA, new Date("2026-12-01T20:00:00Z"), 12, 60);
  assert.equal(p.length, 13); assert.ok(p.every((x) => isFinite(x.alt) && isFinite(x.az)));
});

test("eclipses: 2026–27 events and their visibility from Saudi sites", () => {
  const e = MA.eclipses(ABHA, new Date("2026-01-01T00:00:00Z"), 3);
  assert.equal(e.lunar[0].kind, "total"); assert.equal(e.lunar[0].peak.slice(0, 10), "2026-03-03");
  assert.equal(e.lunar[0].visibility_ar, "لا يُرى من موقعك (القمر تحت الأفق)", "peak at 11:33 UT = daytime in Saudi Arabia");
  assert.equal(e.lunar[1].kind, "partial"); assert.equal(e.lunar[1].peak.slice(0, 10), "2026-08-28");
  assert.equal(e.lunar[1].partial_visible, true, "partial phase above the horizon from Abha before moonset");
  assert.deepEqual(e.solar_global.slice(0, 2).map((x) => [x.kind, x.peak.slice(0, 10)]), [["annular", "2026-02-17"], ["total", "2026-08-12"]]);
  const riyadh = MA.eclipses(new A.Observer(24.7136, 46.6753, 600), new Date("2026-01-01T00:00:00Z"), 1);
  assert.equal(riyadh.solar_local[0].peak.slice(0, 10), "2027-08-02"); assert.ok(riyadh.solar_local[0].obscuration > 0.6);
});

// ---------- data provenance ----------
test("gazetteer features: counts, coordinates, Arabic names and scholars checked against the source", () => {
  assert.equal(FEAT.source.license, "Public domain (U.S. Government work)");
  assert.equal(FEAT.source.export_records, 9085); assert.equal(FEAT.count, 2022);
  assert.ok(FEATS.every((f) => Math.abs(f.lat) <= 90 && f.lon >= -180 && f.lon <= 180));
  const tycho = byName("Tycho"); assert.ok(Math.abs(tycho.lat + 43.3) < 0.1 && Math.abs(tycho.lon + 11.2) < 0.1 && Math.abs(tycho.diam_km - 85) < 2);
  for (const k of Object.keys(NAMES.features)) assert.ok(byName(k), "Arabic name for a gazetteer feature: " + k);
  for (const k of NAMES.scholars) assert.match(byName(k).origin, /Arab|Persian|Iraqi|Syrian|Egyptian|Moroccan|Spanish|Mongolian|al-|Al-|Ibn/, k);
  assert.equal(NAMES.features.Albategnius, "البتاني"); assert.equal(NAMES.features["Mare Tranquillitatis"], "بحر الهدوء");
  const codes = new Set(FEATS.map((f) => f.code)); for (const c of codes) assert.ok(NAMES.types[c], "Arabic type for " + c);
});

test("landing sites (NSSDCA) agree with the IAU 'Statio' names within 3 km", () => {
  const km = (a, b) => { const r = Math.PI / 180, c = Math.sin(a.lat * r) * Math.sin(b.lat * r) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.cos((a.lon - b.lon) * r); return 1737.4 * Math.acos(Math.min(1, c)); };
  const L = (n) => { const l = LAND.landings.find((x) => x.craft === n); return { lat: l.lat, lon: l.lon > 180 ? l.lon - 360 : l.lon }; };
  assert.ok(km(L("Apollo 11"), byName("Statio Tranquillitatis")) < 3);
  assert.ok(km(L("Chang'e 4"), byName("Statio Tianhe")) < 3);
  assert.ok(km(L("Chandrayaan 3"), byName("Statio Shiv Shakti")) < 3);
  assert.match(LAND.source.url, /nssdc\.gsfc\.nasa\.gov/);
  assert.ok(LAND.landings.length >= 25 && LAND.landings.every((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.date)));
});

test("reference map: NASA LROC mosaic files present and documented", () => {
  const b = fs.readFileSync("data/moon/lroc_color_poles_2k.jpg");
  assert.equal(b[0], 0xff); assert.equal(b[1], 0xd8);
  assert.equal(require("crypto").createHash("sha256").update(b).digest("hex"), "4dcf81e6965fcdbc9026aa24df50bfab1303bdd4550080b96260976fbe17cbeb", "same bytes as NASA's LFS object");
  assert.match(fs.readFileSync("data/moon/README.md", "utf8"), /Public domain \(NASA\)/);
});

// ---------- matching ----------
function photo(date, rot, cx, cy, r, W, H, mirror, seed) {
  const info = MA.info(new Date(date), ABHA), geo = { cx, cy, r, rot, mirror: !!mirror, axis_pa: info.axis_pa, lib: info.libration, sun: info.subsolar };
  const img = MM.render(W, H, geo, MAP); let mx = 0; for (const v of img) mx = Math.max(mx, v);
  let s = seed || 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) out[i] = Math.max(0, Math.min(255, 12 + 235 * Math.pow(img[i] / mx, 0.8) + 8 * (rnd() - 0.5)));
  return { img: out, info, geo };
}

test("disk, rotation and mirroring are recovered in every phase; labels land on the right spot", () => {
  const W = 560, H = 480;
  for (const [date, rot, mirror] of [["2026-12-24T01:28:00Z", 37, false], ["2026-12-17T16:00:00Z", 120, false], ["2026-12-01T22:00:00Z", 75, false], ["2026-12-20T20:00:00Z", 50, true]]) {
    const p = photo(date, rot, 290, 235, 160, W, H, mirror);
    const res = MM.analyze(p.img, W, H, p.info, MAP, { allowMirror: true });
    assert.ok(res.ok, date + " " + res.message_ar + " " + (res.reasons || []).join("; "));
    assert.ok(Math.hypot(res.disk.cx - 290, res.disk.cy - 235) < 3 && Math.abs(res.disk.r - 160) < 3, "disk " + JSON.stringify([res.disk.cx, res.disk.cy, res.disk.r]));
    assert.ok(Math.abs(((res.geo.rot - rot + 540) % 360) - 180) < 2, "rotation " + res.geo.rot);
    assert.equal(res.geo.mirror, mirror);
    const vis = MM.visibleFeatures(res, p.img, W, H, FEATS);
    assert.ok(vis.length > 10);
    for (const v of vis.slice(0, 30)) { const t = MM.selenoToImage(v.lat, v.lon, p.geo); assert.ok(Math.hypot(t.x - v.x, t.y - v.y) < 4, v.name); }
    assert.ok(vis.every((v) => MM.incidence(v.lat, v.lon, p.info.subsolar) > 0), "no feature on the night side is listed");
  }
});

test("no invented recognition: noise, a featureless disk, a lamp-like rectangle and a tiny Moon", () => {
  const W = 400, H = 400, info = MA.info(new Date("2026-12-20T20:00:00Z"), ABHA);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const noise = new Float32Array(W * H).map(() => 20 + 10 * rnd());
  assert.equal(MM.analyze(noise, W, H, info, MAP, {}).reason, "no_disk");
  const plain = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) plain[y * W + x] = (Math.hypot(x - 200, y - 200) < 120 ? 230 : 15) + 6 * rnd();
  const rp = MM.analyze(plain, W, H, info, MAP, {}); assert.equal(rp.ok, false); assert.equal(MM.visibleFeatures(rp, plain, W, H, FEATS).length, 0);
  const rect = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rect[y * W + x] = (Math.abs(x - 200) < 90 && Math.abs(y - 200) < 60 ? 220 : 15) + 6 * rnd();
  assert.equal(MM.analyze(rect, W, H, info, MAP, {}).ok, false);
  const tiny = photo("2026-12-20T20:00:00Z", 10, 200, 200, 20, W, H);
  const rt = MM.analyze(tiny.img, W, H, tiny.info, MAP, {}); assert.equal(rt.ok, false); assert.match(rt.reasons.join(" "), /صغير جداً/);
});

test("image ↔ selenographic geometry round-trips", () => {
  const geo = { cx: 200, cy: 180, r: 150, rot: 33, mirror: true, axis_pa: 20, lib: { lat: 4, lon: -6 }, sun: { lat: 1, lon: 30 } };
  for (const [la, lo] of [[0, 0], [30, -40], [-50, 60], [10, 80]]) {
    const q = MM.selenoToImage(la, lo, geo); if (!q) continue; const b = MM.imageToSeleno(q.x, q.y, geo);
    assert.ok(Math.abs(b.lat - la) < 1e-6 && Math.abs(((b.lon - lo + 540) % 360) - 180) < 1e-6);
  }
  assert.equal(MM.selenoToImage(0, 180, geo), null, "far side is not drawn");
});

// ---------- photo log & camera ----------
test("photo log records, trend, comparison and share text", () => {
  const i1 = MA.info(new Date("2026-12-17T16:00:00Z"), ABHA), i2 = MA.info(new Date("2026-12-24T01:28:00Z"), ABHA);
  const a = PL.record({ info: i1, takenAt: new Date("2026-12-17T16:00:00Z"), location: null, width: 4032, height: 3024, source: "test", bytes: 1 });
  const b = PL.record({ info: i2, takenAt: new Date("2026-12-24T01:28:00Z"), location: { lat: 18.22, lon: 42.51, approximate: true }, width: 4032, height: 3024, source: "test" });
  assert.equal(a.location, null); assert.equal(b.location.approximate, true); assert.equal(a.kind, "original_photo");
  assert.deepEqual(PL.trend([b, a]).map((r) => r.id), [a.id, b.id]);
  const c = PL.compare(a, b); assert.ok(Math.abs(c.days - 6.4) < 0.1); assert.ok(c.d_illumination > 0.4); assert.ok(c.d_diam_pct > 0);
  assert.match(PL.shareText(b), /بدر/); assert.match(PL.shareText(a), /بلا موقع/);
});

test("camera controls: only what the device exposes", () => {
  const none = CC.describe({}, {}); assert.ok(none.every((c) => c.supported === false));
  const full = CC.describe({ zoom: { min: 1, max: 10, step: 0.1 }, focusMode: ["continuous", "manual"], focusDistance: { min: 0, max: 1 }, exposureCompensation: { min: -3, max: 3, step: 0.33 } }, { zoom: 2 });
  assert.deepEqual(full.map((c) => c.supported), [true, true, true]); assert.equal(full[1].manual, true);
  assert.deepEqual(CC.constraint("zoom", 3), { zoom: 3 }); assert.deepEqual(CC.constraint("focus", 0.9), { focusMode: "manual", focusDistance: 0.9 });
  const l = CC.lenses([{ kind: "videoinput", deviceId: "a", label: "Back Ultra Wide Camera" }, { kind: "videoinput", deviceId: "b", label: "Back Telephoto Camera" }, { kind: "audioinput", deviceId: "c", label: "mic" }]);
  assert.deepEqual(l.map((x) => x.kind), ["ultrawide", "tele"]);
});

// ---------- page ----------
test("page wiring: astronomy tabs, offline cache, sources, labels, no keys", () => {
  const html = fs.readFileSync("moon/index.html", "utf8"), app = fs.readFileSync("moon/moon-app.js", "utf8"), sw = fs.readFileSync("moon/sw.js", "utf8");
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) assert.ok(fs.existsSync(path.join("moon", m[1])), m[1]);
  for (const m of sw.matchAll(/"(\.\.?\/[^"]*)"/g)) assert.ok(m[1] === "./" || fs.existsSync(path.join("moon", m[1])), m[1]);
  for (const f of ["sky/index.html", "sat-radar/index.html"]) assert.match(fs.readFileSync(f, "utf8"), /href="\.\.\/moon\/"/, f);
  assert.match(html, /svs\.gsfc\.nasa\.gov/); assert.match(html, /planetarynames\.wr\.usgs\.gov/); assert.match(html, /nssdc\.gsfc\.nasa\.gov/);
  assert.match(html, /محاكاة/, "simulations are labelled"); assert.match(app, /الأصل دون تعديل/); assert.match(app, /تراكب محسوب، ليس جزءاً من الصورة/);
  assert.doesNotMatch(html + app, /api[_-]?key|apikey|secret|token=/i);
  assert.doesNotMatch(app, /getCurrentPosition/, "location only via MyLocation");
  assert.match(app, /withLoc"\)\.checked/, "photo location only when the user ticks it");
  assert.match(sw, /origin !== self\.location\.origin\) return/);
});

test("realistic display rendering: camera-like exposure, near-neutral colour, earthshine, low-Moon colour", () => {
  const W = 160, H = 160, render = (date, alt) => {
    const i = MA.info(new Date(date), ABHA), geo = { cx: 80, cy: 80, r: 76, rot: 0, mirror: false, axis_pa: i.axis_pa, lib: i.libration, sun: i.subsolar };
    return { img: MM.renderRealistic(W, H, geo, MAP, { phaseAngle: i.phase_angle, illumination: i.illumination, altitude: alt }), geo };
  };
  const stats = (img) => { let lit = [], dark = [], rS = 0, bS = 0; for (let k = 0; k < img.length; k += 4) { if (img[k + 3] < 255) continue; const l = (img[k] + img[k + 1] + img[k + 2]) / 3; (l > 40 ? lit : dark).push(l); if (l > 40) { rS += img[k]; bS += img[k + 2]; } } lit.sort((a, b) => a - b); return { lit, dark, rb: rS / Math.max(1, bS) }; };
  const full = stats(render("2026-12-24T01:28:00Z", 60).img);
  assert.ok(full.lit.length > 0.95 * Math.PI * 76 * 76 * 0.9, "full Moon lit everywhere");
  assert.ok(full.lit[Math.floor(full.lit.length * 0.95)] > 200, "highlands bright, not grey");
  assert.ok(full.rb > 1.0 && full.rb < 1.15, "near-neutral warm grey high in the sky: R/B " + full.rb.toFixed(3));
  const cres = stats(render("2026-12-12T15:30:00Z", 30).img);
  assert.ok(cres.lit.length > 0 && cres.lit[Math.floor(cres.lit.length * 0.95)] > 190, "a thin crescent is exposed like a camera would, not a dim sliver");
  const nightMean = cres.dark.reduce((a, b) => a + b, 0) / cres.dark.length;
  assert.ok(nightMean > 0.3 && nightMean < 20, "faint earthshine on the night side: " + nightMean.toFixed(2));
  const low = stats(render("2026-12-24T01:28:00Z", 4).img);
  assert.ok(low.rb > full.rb + 0.25, "a low Moon is yellow-orange through the atmosphere: R/B " + low.rb.toFixed(3));
  // The display renderer does not change the geometry used for matching.
  const g = render("2026-12-20T20:00:00Z", 45).geo;
  assert.equal(MM.renderAt(80, 80, g, MAP) === null, false);
});

test("photo quality explains why a match fails: overexposed, halo, small (real failing photo pattern)", () => {
  // Synthetic version of a hazy, overexposed, small half Moon: saturated lit part + wide glow.
  const W = 400, H = 300, g = new Float32Array(W * H), cx = 200, cy = 150, r = 50;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - cx, y - cy), lit = d < r && y > cy - 5;
    g[y * W + x] = lit ? 255 : 36 + 90 * Math.exp(-Math.max(0, d - r) / 30) * (y > cy - 30 ? 1 : 0.6);
  }
  const disk = MM.detectDisk(g, W, H, {});
  assert.ok(disk);
  const q = MM.photoQuality(g, W, H, disk), ids = q.issues.map(i => i.id);
  assert.ok(ids.includes("overexposed"), ids.join()); assert.ok(ids.includes("small"), ids.join());
  assert.ok(q.issues.every(i => i.fix_ar && i.ar));
  // A clean rendered Moon raises no quality warning.
  const i = MA.info(new Date("2026-12-20T20:00:00Z"), ABHA), geo = { cx: 150, cy: 150, r: 120, rot: 0, mirror: false, axis_pa: i.axis_pa, lib: i.libration, sun: i.subsolar };
  const img = MM.renderRealistic(300, 300, geo, MAP, { phaseAngle: i.phase_angle, illumination: i.illumination, altitude: 50 });
  const gg = new Float32Array(300 * 300); for (let k = 0; k < gg.length; k++) gg[k] = (img[4 * k] + img[4 * k + 1] + img[4 * k + 2]) / 3;
  const res = MM.analyze(gg, 300, 300, i, MAP, { allowMirror: true });
  assert.deepEqual(res.quality.issues, []); assert.deepEqual(res.advice_ar, []);
});
test("moon camera has the guide towards the Moon (arrow, ring, compass) and it can be turned off", () => {
  const html = fs.readFileSync("moon/index.html", "utf8"), app = fs.readFileSync("moon/moon-app.js", "utf8");
  for (const id of ["mRing", "mArrow", "mGuide", "guideOn"]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /ar-guide\.js/); assert.match(app, /ArGuide\.screenAim\(G\.pose, \{ alt: m\.alt, az: m\.az \}, 5\)/);
  assert.match(app, /DeviceOrientationEvent\.requestPermission/);
  assert.match(app, /res\.advice_ar/);
});
