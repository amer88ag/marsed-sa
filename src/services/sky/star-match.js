// Lightweight plate solving for the camera view: detect point sources in a frame, then find the
// similarity transform (rotation, scale, shift) that maps the predicted star positions (from the
// current phone pose) onto them. The transform corrects the heading, tilt, roll and field of view.
// It is a local, approximate solve around the sensor pose — not a blind all-sky solve — and it needs
// a dark sky with at least four catalogue stars in frame. Pure JS, no network.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.StarMatch = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // gray: Uint8Array/Float32Array luminance, row-major w×h. Returns sources sorted by flux (brightest first).
  function detect(gray, w, h, opts) {
    opts = opts || {};
    const k = opts.sigma || 5, maxArea = opts.maxArea || 400, minArea = opts.minArea || 2, maxN = opts.max || 40;
    // Robust background: median and MAD over a sample.
    const sample = [], step = Math.max(1, Math.floor(gray.length / 20000));
    for (let i = 0; i < gray.length; i += step) sample.push(gray[i]);
    sample.sort(function (a, b) { return a - b; });
    const med = sample[sample.length >> 1];
    const dev = sample.map(function (v) { return Math.abs(v - med); }).sort(function (a, b) { return a - b; });
    const mad = Math.max(1, dev[dev.length >> 1] * 1.4826);
    const thr = Math.max(med + k * mad, med + (opts.minDelta || 25));
    const seen = new Uint8Array(w * h), out = [], stack = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i0 = y * w + x;
      if (seen[i0] || gray[i0] < thr) continue;
      let area = 0, sx = 0, sy = 0, sf = 0, peak = 0, touchesEdge = false;
      stack.push(i0); seen[i0] = 1;
      while (stack.length) {
        const i = stack.pop(), px = i % w, py = (i - px) / w, v = gray[i] - med;
        area++; sx += px * v; sy += py * v; sf += v; if (gray[i] > peak) peak = gray[i];
        if (px <= 1 || py <= 1 || px >= w - 2 || py >= h - 2) touchesEdge = true;
        const nb = [i - 1, i + 1, i - w, i + w];
        for (let n = 0; n < 4; n++) { const j = nb[n]; if (j >= 0 && j < w * h && !seen[j] && gray[j] >= thr) { seen[j] = 1; stack.push(j); } }
      }
      if (area < minArea || area > maxArea || touchesEdge || sf <= 0) continue;
      out.push({ x: sx / sf, y: sy / sf, flux: sf, area: area, peak: peak });
    }
    out.sort(function (a, b) { return b.flux - a.flux; });
    return { sources: out.slice(0, maxN), background: med, noise: mad, threshold: thr };
  }

  function transformFrom(p1, p2, d1, d2) {
    const px = p2.x - p1.x, py = p2.y - p1.y, dx = d2.x - d1.x, dy = d2.y - d1.y;
    const lp = Math.hypot(px, py), ld = Math.hypot(dx, dy);
    if (lp < 1e-6 || ld < 1e-6) return null;
    const s = ld / lp, th = Math.atan2(dy, dx) - Math.atan2(py, px);
    const c = s * Math.cos(th), sn = s * Math.sin(th);
    return { a: c, b: sn, tx: d1.x - (c * p1.x - sn * p1.y), ty: d1.y - (sn * p1.x + c * p1.y), s: s, theta: th };
  }
  function apply(T, p) { return { x: T.a * p.x - T.b * p.y + T.tx, y: T.b * p.x + T.a * p.y + T.ty }; }

  // Least-squares similarity from matched pairs.
  function fit(pairs) {
    const n = pairs.length; if (n < 2) return null;
    let mpx = 0, mpy = 0, mdx = 0, mdy = 0;
    pairs.forEach(function (q) { mpx += q.p.x; mpy += q.p.y; mdx += q.d.x; mdy += q.d.y; });
    mpx /= n; mpy /= n; mdx /= n; mdy /= n;
    let sxx = 0, sab = 0, sba = 0;
    pairs.forEach(function (q) {
      const px = q.p.x - mpx, py = q.p.y - mpy, dx = q.d.x - mdx, dy = q.d.y - mdy;
      sxx += px * px + py * py; sab += px * dx + py * dy; sba += px * dy - py * dx;
    });
    if (sxx < 1e-9) return null;
    const a = sab / sxx, b = sba / sxx;
    return { a: a, b: b, tx: mdx - (a * mpx - b * mpy), ty: mdy - (b * mpx + a * mpy), s: Math.hypot(a, b), theta: Math.atan2(b, a) };
  }

  function matchAll(T, predicted, detected, tol) {
    const used = new Set(), pairs = [];
    predicted.forEach(function (p) {
      const q = apply(T, p); let best = -1, bd = tol;
      detected.forEach(function (d, j) { if (used.has(j)) return; const e = Math.hypot(d.x - q.x, d.y - q.y); if (e < bd) { bd = e; best = j; } });
      if (best >= 0) { used.add(best); pairs.push({ p: p, d: detected[best], err: bd }); }
    });
    return pairs;
  }

  // predicted: [{x, y, id, mag}] (pixels, from the sensor pose), detected: [{x, y, flux}] (pixels).
  // opts: tolerance px, scale range, max rotation (deg), minimum inliers.
  function solve(predicted, detected, opts) {
    opts = opts || {};
    const tol = opts.tolerance || 6, sMin = opts.scaleMin || 0.8, sMax = opts.scaleMax || 1.25;
    const maxRot = (opts.maxRotationDeg === undefined ? 30 : opts.maxRotationDeg) * Math.PI / 180;
    const minIn = opts.minInliers || 4;
    const P = predicted.slice().sort(function (a, b) { return a.mag - b.mag; }).slice(0, opts.maxPredicted || 25);
    const D = detected.slice(0, opts.maxDetected || 25);
    if (P.length < minIn || D.length < minIn) return { ok: false, reason: "too_few_stars", predicted: P.length, detected: D.length };
    const PH = P.slice(0, 10), DH = D.slice(0, 14);
    let best = null;
    for (let i = 0; i < PH.length; i++) for (let j = 0; j < PH.length; j++) {
      if (i === j) continue;
      for (let k = 0; k < DH.length; k++) for (let l = 0; l < DH.length; l++) {
        if (k === l) continue;
        const T = transformFrom(PH[i], PH[j], DH[k], DH[l]);
        if (!T || T.s < sMin || T.s > sMax || Math.abs(Math.atan2(Math.sin(T.theta), Math.cos(T.theta))) > maxRot) continue;
        // Quick count.
        let c = 0;
        for (let m = 0; m < P.length; m++) { const q = apply(T, P[m]); for (let n = 0; n < D.length; n++) { if (Math.abs(D[n].x - q.x) < tol && Math.abs(D[n].y - q.y) < tol) { c++; break; } } }
        if (!best || c > best.count) best = { T: T, count: c };
      }
    }
    if (!best || best.count < minIn) return { ok: false, reason: "no_consistent_pattern", best_inliers: best ? best.count : 0 };
    let T = best.T, pairs = matchAll(T, P, D, tol);
    for (let it = 0; it < 3; it++) { const F = fit(pairs); if (!F) break; T = F; pairs = matchAll(T, P, D, tol); }
    // Significance: with 4 free parameters, a handful of coincidences happen easily in random fields.
    // Require enough inliers overall, a fair share of the smaller list, and the bright stars to agree.
    const need = Math.max(opts.minAccepted || 6, Math.ceil((opts.minFraction || 0.35) * Math.min(P.length, D.length)));
    const brightIds = new Set(P.slice(0, 5).map(function (p) { return p.id; }));
    const brightMatched = pairs.filter(function (q) { return brightIds.has(q.p.id); }).length;
    if (pairs.length < need || brightMatched < Math.min(2, brightIds.size)) return { ok: false, reason: "not_significant", best_inliers: pairs.length, needed: need, bright_matched: brightMatched };
    // Geometry: the matched stars must spread over the frame, not sit in one clump or on one line
    // (a clump or a line fits almost any rotation/scale and says little about the pointing).
    const spreadInfo = spread(pairs.map(function (q) { return q.d; }));
    const fr = opts.frame ? Math.min(opts.frame.w, opts.frame.h) : null;
    if (fr && (spreadInfo.extent < (opts.minExtent || 0.3) * fr || spreadInfo.minorStd < (opts.minMinor || 0.04) * fr))
      return { ok: false, reason: "clustered", best_inliers: pairs.length, extent_px: spreadInfo.extent, minor_px: spreadInfo.minorStd };
    const rms = Math.sqrt(pairs.reduce(function (s, q) { const r = apply(T, q.p); return s + Math.pow(r.x - q.d.x, 2) + Math.pow(r.y - q.d.y, 2); }, 0) / pairs.length);
    return { ok: true, transform: { a: T.a, b: T.b, tx: T.tx, ty: T.ty, scale: T.s, rotation_deg: T.theta * 180 / Math.PI }, inliers: pairs.length, rms_px: rms, extent_px: spreadInfo.extent, minor_px: spreadInfo.minorStd,
      matches: pairs.map(function (q) { return { id: q.p.id, x: q.d.x, y: q.d.y }; }) };
  }

  // Spread of points: largest pairwise distance and the standard deviation along the minor principal axis.
  function spread(pts) {
    const n = pts.length; if (n < 2) return { extent: 0, minorStd: 0 };
    let mx = 0, my = 0; pts.forEach(function (p) { mx += p.x; my += p.y; }); mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0, ext = 0;
    pts.forEach(function (p, i) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; for (let j = i + 1; j < n; j++) ext = Math.max(ext, Math.hypot(p.x - pts[j].x, p.y - pts[j].y)); });
    sxx /= n; syy /= n; sxy /= n;
    const tr = sxx + syy, disc = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) / 4 + sxy * sxy));
    return { extent: ext, minorStd: Math.sqrt(Math.max(0, tr / 2 - disc)) };
  }
  // Is this frame usable for star matching at all? background/noise come from detect() (0–255 luminance).
  //  too_bright — twilight, moonlit haze or city glow: the background is high, stars drown
  //  too_dark_noisy — exposure too short / covered lens: almost nothing above the noise
  function skyCheck(det, expected) {
    if (!det) return { ok: false, reason: "no_image" };
    if (det.background >= 110) return { ok: false, reason: "too_bright" };
    if (det.sources.length === 0 && det.noise <= 2 && det.background < 8) return { ok: false, reason: "too_dark_noisy" };
    if (det.sources.length < 4) return { ok: false, reason: "too_few_stars" };
    if (expected && det.sources.length >= 38 && expected < 10) return { ok: false, reason: "too_many_lights" };
    return { ok: true };
  }
  // Inverse transform of a point (detected/screen space → predicted space).
  function invert(T, p) { const det = T.a * T.a + T.b * T.b, x = p.x - T.tx, y = p.y - T.ty; return { x: (T.a * x + T.b * y) / det, y: (-T.b * x + T.a * y) / det }; }

  return { detect, solve, apply, invert, fit, spread, skyCheck };
});
