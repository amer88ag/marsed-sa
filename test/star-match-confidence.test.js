"use strict";
// Plate-solve evidence and identification confidence (sky guide camera).
// Synthetic star fields only: they check the logic, not a real phone camera or a real sky.
const test = require("node:test");
const assert = require("node:assert/strict");
const SM = require("../src/services/sky/star-match.js");
const PI = require("../src/services/sky/point-identify.js");

// Deterministic pseudo-random generator.
function rng(seed) { let s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const W = 480, H = 640;
function field(n, seed, box) {
  const r = rng(seed), b = box || { x0: 30, y0: 30, x1: W - 30, y1: H - 30 };
  return Array.from({ length: n }, (_, i) => ({ id: i, x: b.x0 + r() * (b.x1 - b.x0), y: b.y0 + r() * (b.y1 - b.y0), mag: 0.5 + i * 0.15 }));
}
// Detected = predicted rotated 6°, scaled 1.04, shifted, plus 1 px noise, plus some random extra lights.
function observe(pred, seed, extra) {
  const r = rng(seed), th = 6 * Math.PI / 180, s = 1.04, c = Math.cos(th) * s, sn = Math.sin(th) * s;
  const det = pred.map(p => ({ x: c * p.x - sn * p.y + 25 + (r() - 0.5), y: sn * p.x + c * p.y - 18 + (r() - 0.5), flux: 1000 - p.mag * 100 }));
  for (let i = 0; i < (extra || 0); i++) det.push({ x: r() * W, y: r() * H, flux: 50 });
  return det.sort((a, b) => b.flux - a.flux);
}

test("correct match: well-spread stars are solved with small error and report extent", () => {
  const pred = field(14, 7), res = SM.solve(pred, observe(pred, 3, 4), { tolerance: 7, maxRotationDeg: 25, frame: { w: W, h: H } });
  assert.equal(res.ok, true);
  assert.ok(res.inliers >= 10, "inliers " + res.inliers);
  assert.ok(res.rms_px < 2, "rms " + res.rms_px);
  assert.ok(res.extent_px > 0.3 * W);
});

test("false match: random lights unrelated to the catalogue are rejected", () => {
  let accepted = 0;
  for (let k = 0; k < 20; k++) {
    const pred = field(14, 100 + k), lights = field(20, 900 + k).map(p => ({ x: p.x, y: p.y, flux: 500 - p.mag }));
    if (SM.solve(pred, lights, { tolerance: 7, maxRotationDeg: 25, frame: { w: W, h: H } }).ok) accepted++;
  }
  assert.equal(accepted, 0, "random fields must not pass as a match");
});

test("clustered stars: a match confined to a small patch is refused (reason 'clustered')", () => {
  const pred = field(12, 11, { x0: 200, y0: 300, x1: 260, y1: 360 });
  const res = SM.solve(pred, observe(pred, 5, 0), { tolerance: 7, maxRotationDeg: 25, frame: { w: W, h: H } });
  assert.equal(res.ok, false); assert.equal(res.reason, "clustered");
});

test("stars on one line are refused too", () => {
  const pred = Array.from({ length: 10 }, (_, i) => ({ id: i, x: 40 + i * 40, y: 100 + i * 45, mag: 1 + i * 0.2 }));
  const res = SM.solve(pred, observe(pred, 9, 0), { tolerance: 7, maxRotationDeg: 25, frame: { w: W, h: H } });
  assert.equal(res.ok, false); assert.equal(res.reason, "clustered");
});

test("unsuitable sky: bright background, black frame, too few stars", () => {
  const gray = (w, h, bg, stars) => { const g = new Float32Array(w * h).fill(bg); (stars || []).forEach(([x, y]) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) g[(y + dy) * w + x + dx] = 255; }); return g; };
  assert.equal(SM.skyCheck(SM.detect(gray(120, 120, 160), 120, 120, {})).reason, "too_bright");
  assert.equal(SM.skyCheck(SM.detect(gray(120, 120, 0), 120, 120, {})).reason, "too_dark_noisy");
  assert.equal(SM.skyCheck(SM.detect(gray(120, 120, 12, [[20, 20], [60, 70]]), 120, 120, {})).reason, "too_few_stars");
  const ok = SM.skyCheck(SM.detect(gray(120, 120, 12, [[20, 20], [60, 70], [90, 30], [30, 95], [100, 100]]), 120, 120, {}));
  assert.equal(ok.ok, true);
  assert.equal(SM.skyCheck(null).ok, false);
});

test("confidence: high only with a recent, multi-star, low-error match; compass alone is never high", () => {
  const one = { best: { kind: "star", separation: 0.4, label: "النسر الواقع" }, others: [], radius: 5 };
  assert.equal(PI.confidence(one, null).level, "approx", "compass only");
  assert.equal(PI.confidence(one, { ageSec: 20, errDeg: 0.1, inliers: 8 }).level, "high");
  assert.equal(PI.confidence(one, { ageSec: 20, errDeg: 0.1, inliers: 4 }).level, "approx", "too few stars in the match");
  assert.equal(PI.confidence(one, { ageSec: 20, errDeg: 1.5, inliers: 9 }).level, "approx", "match error too large");
  assert.equal(PI.confidence(one, { ageSec: 200, errDeg: 0.1, inliers: 9 }).level, "approx", "stale match");
  assert.equal(PI.confidence(one, { ageSec: 20, errDeg: NaN, inliers: 9 }).level, "approx", "unknown error");
  const high = PI.confidence(one, { ageSec: 20, errDeg: 0.12, inliers: 8 });
  assert.match(high.note, /8 نجوم/); assert.match(high.note, /0\.12°/);
  const two = { best: { kind: "star", separation: 0.5 }, others: [{ kind: "star", separation: 0.8 }], radius: 5 };
  assert.equal(PI.confidence(two, { ageSec: 5, errDeg: 0.1, inliers: 10 }).level, "ambiguous", "uncertain when two stars share the circle");
});

test("identification card says «على الأرجح … (غير مؤكد)» unless confidence is high", () => {
  const src = require("node:fs").readFileSync("sky/sky-app.js", "utf8");
  assert.match(src, /conf\.level === "high" \? "تم التعرّف بالصورة: " : "على الأرجح: "/);
  assert.match(src, /inliers: AR\.lastMatch\.inliers/);
  assert.match(src, /frame: \{ w: W, h: H \}/);
  assert.match(src, /StarMatch\.skyCheck\(det\)/);
});

test("calibration restore policy: future time, NaN or missing parts are dropped; a fresh sane one is kept", () => {
  const DP = require("../src/services/sky/device-pose.js"), now = Date.now();
  assert.equal(DP.restoreCalibration({ d_alt: 2, d_az: 5, d_roll: 0, t: now + 3600e3 }, now), null, "future time");
  assert.equal(DP.restoreCalibration({ d_alt: NaN, d_az: 5, d_roll: 0, t: now }, now), null, "NaN");
  assert.equal(DP.restoreCalibration({ d_az: 5, t: now }, now), null, "missing altitude");
  assert.equal(DP.restoreCalibration("x", now), null);
  assert.deepEqual(DP.restoreCalibration({ d_alt: 2, d_az: 5, d_roll: 1, t: now - 5000 }, now), { d_alt: 2, d_az: 5, d_roll: 1, t: now - 5000 });
});
