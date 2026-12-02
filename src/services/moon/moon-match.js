// Recognise the Moon in a photo and match it to the reference map.
// 1) find the disk (largest bright region; RANSAC circle on its sharp limb),
// 2) render the expected appearance at the photo time (orthographic, libration, axis angle, sunlight on
//    the LROC albedo map) and search the image rotation (and mirroring) by normalised cross-correlation,
// 3) report confidence; list features only when the match is reliable, the feature is lit and in view,
//    large enough in pixels, and the photo is bright there. Nothing is labelled otherwise.
// Images are grey arrays (0–255), row-major, y downwards. Pure JS.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MoonMatch = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, R_MOON = 1737.4;

  function otsu(gray) {
    const h = new Array(256).fill(0); for (let i = 0; i < gray.length; i++) h[Math.max(0, Math.min(255, gray[i] | 0))]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
    let sB = 0, wB = 0, best = 0, thr = 127; const total = gray.length;
    for (let t = 0; t < 256; t++) { wB += h[t]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += t * h[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; thr = t; } }
    return thr;
  }

  function rng(seed) { let s = seed || 1; return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

  function circle3(a, b, c) {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)); if (Math.abs(d) < 1e-9) return null;
    const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x: x, y: y, r: Math.hypot(a.x - x, a.y - y) };
  }
  // Kåsa algebraic fit.
  function fitCircle(pts) {
    let sx = 0, sy = 0, n = pts.length; pts.forEach(function (p) { sx += p.x; sy += p.y; }); const mx = sx / n, my = sy / n;
    let Suu = 0, Svv = 0, Suv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
    pts.forEach(function (p) { const u = p.x - mx, v = p.y - my; Suu += u * u; Svv += v * v; Suv += u * v; Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u; });
    const det = Suu * Svv - Suv * Suv; if (Math.abs(det) < 1e-9) return null;
    const b1 = 0.5 * (Suuu + Suvv), b2 = 0.5 * (Svvv + Svuu), uc = (b1 * Svv - b2 * Suv) / det, vc = (Suu * b2 - Suv * b1) / det;
    return { x: uc + mx, y: vc + my, r: Math.sqrt(uc * uc + vc * vc + (Suu + Svv) / n) };
  }

  // Finds the lunar disk. Returns null when there is no plausible disk.
  function detectDisk(gray, w, h, opts) {
    opts = opts || {};
    const thr = Math.max(otsu(gray), opts.minThreshold || 40);
    // Background: median of pixels below the threshold.
    const lab = new Int32Array(w * h).fill(-1), sizes = [];
    for (let i = 0; i < w * h; i++) {
      if (lab[i] >= 0 || gray[i] < thr) continue;
      const id = sizes.length, st = [i]; lab[i] = id; let n = 0;
      while (st.length) { const j = st.pop(); n++; const x = j % w, y = (j - x) / w;
        if (x > 0 && lab[j - 1] < 0 && gray[j - 1] >= thr) { lab[j - 1] = id; st.push(j - 1); }
        if (x < w - 1 && lab[j + 1] < 0 && gray[j + 1] >= thr) { lab[j + 1] = id; st.push(j + 1); }
        if (y > 0 && lab[j - w] < 0 && gray[j - w] >= thr) { lab[j - w] = id; st.push(j - w); }
        if (y < h - 1 && lab[j + w] < 0 && gray[j + w] >= thr) { lab[j + w] = id; st.push(j + w); } }
      sizes.push(n);
    }
    if (!sizes.length) return null;
    let big = 0; for (let k = 1; k < sizes.length; k++) if (sizes[k] > sizes[big]) big = k;
    if (sizes[big] < (opts.minArea || 150)) return null;
    // Boundary points with Sobel gradient weight.
    const pts = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (lab[i] !== big) continue;
      if (lab[i - 1] === big && lab[i + 1] === big && lab[i - w] === big && lab[i + w] === big) continue;
      const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1];
      const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1];
      const onEdge = x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2;
      pts.push({ x: x, y: y, g: Math.hypot(gx, gy), edge: onEdge });
    }
    if (pts.length < 20) return null;
    const gmax = pts.reduce(function (m, p) { return Math.max(m, p.g); }, 1);
    pts.forEach(function (p) { p.wt = p.edge ? 0 : Math.pow(p.g / gmax, 2); });
    const strong = pts.filter(function (p) { return p.wt > 0.15; }), pool = strong.length >= 10 ? strong : pts;
    const rand = rng(opts.seed || 7), area = sizes[big];
    let best = null;
    for (let it = 0; it < (opts.iterations || 500); it++) {
      const a = pool[(rand() * pool.length) | 0], b = pool[(rand() * pool.length) | 0], c = pool[(rand() * pool.length) | 0];
      const C = circle3(a, b, c); if (!C || C.r < 5 || C.r > Math.max(w, h)) continue;
      if (Math.PI * C.r * C.r < area * 0.95) continue; // the lit region must fit inside the disk
      const tol = 1.5 + C.r * 0.01; let s = 0;
      for (let k = 0; k < pts.length; k++) { const p = pts[k]; if (Math.abs(Math.hypot(p.x - C.x, p.y - C.y) - C.r) < tol) s += p.wt; }
      if (!best || s > best.s) best = { C: C, s: s };
    }
    if (!best) return null;
    const tol = 1.5 + best.C.r * 0.01;
    const inl = pts.filter(function (p) { return p.wt > 0 && Math.abs(Math.hypot(p.x - best.C.x, p.y - best.C.y) - best.C.r) < tol; });
    const C = (inl.length >= 10 && fitCircle(inl)) || best.C;
    const res = inl.map(function (p) { return Math.hypot(p.x - C.x, p.y - C.y) - C.r; });
    const rms = Math.sqrt(res.reduce(function (s, v) { return s + v * v; }, 0) / Math.max(1, res.length));
    // Fraction of the limb circumference supported by edge points.
    const bins = new Array(72).fill(false); inl.forEach(function (p) { bins[Math.floor(((Math.atan2(p.y - C.y, p.x - C.x) + Math.PI) / (2 * Math.PI)) * 72) % 72] = true; });
    const arc = bins.filter(Boolean).length / 72;
    // Lit centroid direction (image angle, y down) and lit fraction.
    let sx = 0, sy = 0, sw = 0, lit = 0;
    for (let i = 0; i < w * h; i++) if (lab[i] === big) { const x = i % w, y = (i - x) / w, v = gray[i]; sx += x * v; sy += y * v; sw += v; lit++; }
    let bg = [], step = Math.max(1, Math.floor(w * h / 5000));
    for (let i = 0; i < w * h; i += step) { const x = i % w, y = (i - x) / w; if (Math.hypot(x - C.x, y - C.y) > C.r * 1.15) bg.push(gray[i]); }
    bg.sort(function (a, b) { return a - b; });
    return { cx: C.x, cy: C.y, r: C.r, rms_px: rms, inliers: inl.length, limb_arc: arc, threshold: thr, lit_fraction: lit / (Math.PI * C.r * C.r),
      lit_dir_deg: Math.atan2(sy / sw - C.y, sx / sw - C.x) * R2D, background: bg.length ? bg[bg.length >> 1] : 0 };
  }

  // ---------- photo quality: why a match may be impossible, and what to do ----------
  // halo: glow around the limb (haze, dirty lens, overexposure) relative to the lit surface;
  // saturated: share of the lit part that is pure white (no surface detail left);
  // diameter_px: size of the Moon in the analysed image.
  function photoQuality(gray, w, h, disk) {
    const ring = [], lit = [];
    const x0 = Math.max(0, Math.floor(disk.cx - disk.r * 1.4)), x1 = Math.min(w - 1, Math.ceil(disk.cx + disk.r * 1.4));
    const y0 = Math.max(0, Math.floor(disk.cy - disk.r * 1.4)), y1 = Math.min(h - 1, Math.ceil(disk.cy + disk.r * 1.4));
    let sat = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const v = gray[y * w + x], d = Math.hypot(x - disk.cx, y - disk.cy);
      if (d > disk.r * 1.05 && d < disk.r * 1.35) ring.push(v);
      else if (d < disk.r && v >= disk.threshold) { lit.push(v); if (v >= 250) sat++; }
    }
    const med = function (a) { if (!a.length) return null; a.sort(function (p, q) { return p - q; }); return a[a.length >> 1]; };
    const mr = med(ring), ml = med(lit), bg = disk.background;
    const halo = mr === null || ml === null || ml - bg < 1 ? null : Math.max(0, (mr - bg) / (ml - bg));
    const q = { halo: halo, saturated: lit.length ? sat / lit.length : null, diameter_px: 2 * disk.r, issues: [] };
    if (q.saturated !== null && q.saturated > 0.2) q.issues.push({ id: "overexposed", ar: "القمر محروق الإضاءة (" + Math.round(q.saturated * 100) + "٪ من الجزء المضيء أبيض تماماً) فاختفت تفاصيل سطحه.", fix_ar: "خفّض التعريض: من شريط «التعريض» أعلاه إن ظهر، أو صوّر بتطبيق الكاميرا في جوالك: المس القمر ثم اسحب علامة الشمس إلى الأسفل حتى تظهر البقع الداكنة، ثم حلّل الصورة من «حلّل صورة التقطتها»." });
    if (halo !== null && halo > 0.2) q.issues.push({ id: "halo", ar: "حول القمر هالة ضوئية قوية (غبار أو رطوبة في الجو، أو عدسة متسخة، أو إضاءة زائدة)، فحافته غير واضحة.", fix_ar: "امسح العدسة، وخفّض التعريض، وجرّب عندما يكون الجو أصفى." });
    if (2 * disk.r < 160) q.issues.push({ id: "small", ar: "القمر صغير في الصورة (قطره نحو " + Math.round(2 * disk.r) + " نقطة) فلا تظهر معالمه.", fix_ar: "قرّب بالزووم ×3 أو أكثر (أو اختر العدسة المقرّبة) حتى يملأ القمر جزءاً كبيراً من الإطار، وثبّت الجوال على شيء ثابت." });
    // When the dark limb is not visible, the fitted disk follows the glow, so its size (and the lit share) is unreliable.
    q.disk_unreliable = q.issues.some(function (i) { return i.id === "halo" || i.id === "overexposed"; });
    return q;
  }

  // ---------- geometry: image ↔ selenographic ----------
  // geo: {cx, cy, r, rot (deg: image angle of celestial north, counter-clockwise from image-up), mirror (bool),
  //       axis_pa (deg), lib: {lat, lon}, sun: {lat, lon}}
  function frame(geo) {
    const rho = geo.rot * D2R, P = geo.axis_pa * D2R;
    const n = [-Math.sin(rho), Math.cos(rho)], e = [-Math.cos(rho), -Math.sin(rho)]; // north, east in image (x right, y up)
    const pole = [Math.cos(P), Math.sin(P)], west = [Math.sin(P), -Math.cos(P)]; // in (N, E) sky components
    return { n: n, e: e, pole: pole, west: west };
  }
  function imageToSeleno(px, py, geo, F) {
    F = F || frame(geo);
    let x = (px - geo.cx) / geo.r; const y = (geo.cy - py) / geo.r; if (geo.mirror) x = -x;
    if (x * x + y * y >= 1) return null;
    const N = x * F.n[0] + y * F.n[1], E = x * F.e[0] + y * F.e[1];
    const v = N * F.pole[0] + E * F.pole[1], hh = N * F.west[0] + E * F.west[1], z = Math.sqrt(Math.max(0, 1 - v * v - hh * hh));
    const p0 = geo.lib.lat * D2R;
    const lat = Math.asin(Math.max(-1, Math.min(1, z * Math.sin(p0) + v * Math.cos(p0)))) * R2D;
    let lon = geo.lib.lon + Math.atan2(hh, z * Math.cos(p0) - v * Math.sin(p0)) * R2D; lon = ((lon + 540) % 360) - 180;
    return { lat: lat, lon: lon };
  }
  function selenoToImage(lat, lon, geo, F) {
    F = F || frame(geo);
    const p0 = geo.lib.lat * D2R, p = lat * D2R, dl = (lon - geo.lib.lon) * D2R;
    const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(dl);
    if (cosc <= 0) return null;
    const hh = Math.cos(p) * Math.sin(dl), v = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(dl);
    const N = v * F.pole[0] + hh * F.west[0], E = v * F.pole[1] + hh * F.west[1];
    let x = N * F.n[0] + E * F.e[0]; const y = N * F.n[1] + E * F.e[1]; if (geo.mirror) x = -x;
    return { x: geo.cx + geo.r * x, y: geo.cy - geo.r * y, mu: cosc };
  }
  function unit(lat, lon) { const a = lat * D2R, b = lon * D2R; return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]; }
  function incidence(lat, lon, sun) { const n = unit(lat, lon), s = unit(sun.lat, sun.lon); return n[0] * s[0] + n[1] * s[1] + n[2] * s[2]; }

  // Albedo map: {w, h, data(0–255)} equirectangular, lon −180…180 left→right, lat 90…−90 top→bottom.
  function albedo(map, lat, lon) {
    const x = ((lon + 180) / 360) * map.w, y = ((90 - lat) / 180) * map.h;
    const xi = Math.min(map.w - 1, Math.max(0, x | 0)), yi = Math.min(map.h - 1, Math.max(0, y | 0));
    return map.data[yi * map.w + xi];
  }

  // Expected brightness at an image pixel (Lommel–Seeliger reflectance on the albedo map).
  function renderAt(px, py, geo, map, F) {
    const s = imageToSeleno(px, py, geo, F); if (!s) return null;
    const ci = incidence(s.lat, s.lon, geo.sun); if (ci <= 0) return 0;
    const ce = incidence(s.lat, s.lon, geo.lib);
    return albedo(map, s.lat, s.lon) * ci / (ci + Math.max(1e-3, ce));
  }

  // Render a w×h grey image of the expected Moon (used for the comparison and for tests).
  function render(w, h, geo, map) {
    const out = new Float32Array(w * h), F = frame(geo);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = renderAt(x + 0.5, y + 0.5, geo, map, F); out[y * w + x] = v === null ? 0 : v; }
    return out;
  }

  // ---------- realistic display rendering (not used for matching) ----------
  // Lunar-Lambert reflectance (McEwen 1996: L falls with phase angle), a soft terminator (finite Sun
  // and relief), faint earthshine on the night side, the LROC colour mosaic desaturated to the Moon's
  // near-neutral colour, atmospheric reddening for a low Moon, filmic tone curve and an anti-aliased limb.
  // opts: {phaseAngle (deg), illumination (0–1), altitude (deg), exposure}
  function sampleRGB(map, lat, lon) {
    const x = ((lon + 180) / 360) * map.w, y = ((90 - lat) / 180) * map.h;
    const x0 = Math.min(map.w - 1, Math.max(0, Math.floor(x))), y0 = Math.min(map.h - 1, Math.max(0, Math.floor(y)));
    const x1 = (x0 + 1) % map.w, y1 = Math.min(map.h - 1, y0 + 1), fx = x - Math.floor(x), fy = y - Math.floor(y);
    const px = function (xx, yy, c) { return map.rgba ? map.rgba[4 * (yy * map.w + xx) + c] : map.data[yy * map.w + xx]; };
    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) out[c] = (px(x0, y0, c) * (1 - fx) + px(x1, y0, c) * fx) * (1 - fy) + (px(x0, y1, c) * (1 - fx) + px(x1, y1, c) * fx) * fy;
    return out;
  }
  function smooth(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
  function realisticPixel(px, py, geo, map, F, o) {
    let x = (px - geo.cx) / geo.r; const y = (geo.cy - py) / geo.r; const rr = Math.sqrt(x * x + y * y);
    const edge = 1 / geo.r; if (rr > 1 + edge) return null;
    const cover = smooth(1 + edge, 1 - edge, rr);
    const pull = rr > 0.9999 ? 0.9999 / rr : 1; // limb pixels: sample just inside the disk
    const s = imageToSeleno(geo.cx + (px - geo.cx) * pull, geo.cy + (py - geo.cy) * pull, geo, F);
    if (!s) return null;
    const mu0 = incidence(s.lat, s.lon, geo.sun), mu = Math.max(1e-3, incidence(s.lat, s.lon, geo.lib));
    const L = Math.max(0, Math.min(1, 1 - (o.phaseAngle || 0) / 140));
    const day = smooth(-0.035, 0.05, mu0); // soft terminator
    const m0 = Math.max(0, mu0);
    let refl = day * ((1 - L) * m0 + 2 * L * m0 / (m0 + mu));
    const earthshine = 0.004 * Math.max(0, 1 - (o.illumination || 0)) * (1 - day); // faint: visible only on thin crescents, as in photos
    refl += earthshine;
    const c = sampleRGB(map, s.lat, s.lon), g = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    const sat = 0.18; // the Moon is close to neutral grey; keep a hint of the mosaic's colour
    const tint = [1.0, 0.975, 0.93];
    const alt = o.altitude === undefined ? 45 : o.altitude;
    const X = alt > 0 ? 1 / (Math.sin(alt * D2R) + 0.50572 * Math.pow(alt + 6.07995, -1.6364)) : 40;
    const Xc = Math.min(X, 10), ext = [Math.exp(-0.08 * (Xc - 1)), Math.exp(-0.12 * (Xc - 1)), Math.exp(-0.21 * (Xc - 1))]; // more blue lost near the horizon
    const lin = [0, 0, 0];
    for (let k = 0; k < 3; k++) lin[k] = Math.max(0, refl * ((g + (c[k] - g) * sat) / 255) * tint[k] * (ext[k] / ext[0]));
    const exp = o.exposure || 2.3, rgb = [0, 0, 0];
    for (let k = 0; k < 3; k++) rgb[k] = 255 * (1 - Math.exp(-lin[k] * exp * 1.6)); // filmic shoulder: bright highlands do not clip
    return { rgb: rgb, lin: lin, a: cover };
  }
  // Renders RGBA (Uint8ClampedArray) of size w×h. Exposure is set the way a camera meters the Moon:
  // the brightest lit area (95th percentile) is placed near the top of the tone curve, so a thin
  // crescent looks as bright as it does to the eye instead of a dim sliver (opts.exposure overrides).
  function renderRealistic(w, h, geo, map, opts) {
    const out = new Uint8ClampedArray(w * h * 4), F = frame(geo), o = Object.assign({}, opts || {}), px = new Array(w * h);
    const lum = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = realisticPixel(x + 0.5, y + 0.5, geo, map, F, Object.assign({}, o, { exposure: 1 }));
      px[y * w + x] = p; if (p) { const l = 0.299 * p.lin[0] + 0.587 * p.lin[1] + 0.114 * p.lin[2]; if (l > 0.01) lum.push(l); }
    }
    let exposure = o.exposure;
    if (!exposure) { lum.sort(function (a, b) { return a - b; }); const p95 = lum.length ? lum[Math.floor(lum.length * 0.95)] : 0.3; exposure = Math.min(12, 1.15 / Math.max(0.02, p95)); }
    for (let i = 0; i < w * h; i++) {
      const p = px[i]; if (!p) continue; const k = 4 * i;
      for (let c = 0; c < 3; c++) out[k + c] = 255 * (1 - Math.exp(-p.lin[c] * exposure * 1.6));
      out[k + 3] = Math.round(255 * p.a);
    }
    out.exposure = exposure;
    return out;
  }

  // NCC between the photo and the rendering on a polar sample grid inside the disk.
  // With detail=true also returns the partial correlation after removing the lighting/shape term
  // (rendering with a flat albedo): only the maria/highland pattern counts, so a lamp, a window or a
  // featureless disk cannot score well.
  function ncc(gray, w, h, geo, map, detail) {
    const F = frame(geo), flat = { w: 1, h: 1, data: [128] }; let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, ss = 0, sss = 0, sas = 0, sbs = 0;
    for (let ri = 1; ri <= 14; ri++) {
      const rr = 0.96 * ri / 14, k = Math.max(8, Math.round(6.283 * ri * 3));
      for (let ai = 0; ai < k; ai++) {
        const ang = 2 * Math.PI * ai / k, px = geo.cx + geo.r * rr * Math.cos(ang), py = geo.cy + geo.r * rr * Math.sin(ang);
        const xi = px | 0, yi = py | 0; if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue;
        const b = renderAt(px, py, geo, map, F); if (b === null) continue;
        const a = gray[yi * w + xi]; n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
        if (detail) { const sh = renderAt(px, py, geo, flat, F) || 0; ss += sh; sss += sh * sh; sas += a * sh; sbs += b * sh; }
      }
    }
    if (n < 30) return null;
    const va = saa - sa * sa / n, vb = sbb - sb * sb / n; if (va <= 1e-6 || vb <= 1e-6) return detail ? { r: 0, partial: 0 } : 0;
    const r = (sab - sa * sb / n) / Math.sqrt(va * vb);
    if (!detail) return r;
    const vs = sss - ss * ss / n; if (vs <= 1e-6) return { r: r, partial: r };
    const ras = (sas - sa * ss / n) / Math.sqrt(va * vs), rbs = (sbs - sb * ss / n) / Math.sqrt(vb * vs);
    const den = Math.sqrt(Math.max(1e-9, (1 - ras * ras) * (1 - rbs * rbs)));
    return { r: r, partial: (r - ras * rbs) / den };
  }

  // Full analysis. info: MoonAstro.info() at capture time. hint: optional {rot} from the phone sensors.
  function analyze(gray, w, h, info, map, opts) {
    opts = opts || {};
    const disk = detectDisk(gray, w, h, opts);
    if (!disk) return { ok: false, reason: "no_disk", message_ar: "لم يُعثر على قرص القمر في الصورة." };
    const base = { cx: disk.cx, cy: disk.cy, r: disk.r, axis_pa: info.axis_pa, lib: info.libration, sun: info.subsolar, mirror: false, rot: 0 };
    // Rotation search (and optional mirror).
    const scan = [];
    [false, true].forEach(function (mir) {
      if (mir && !opts.allowMirror) return;
      for (let r = 0; r < 360; r += 5) { const g = Object.assign({}, base, { rot: r, mirror: mir }), c = ncc(gray, w, h, g, map); if (c !== null) scan.push({ rot: r, mirror: mir, c: c }); }
    });
    if (!scan.length) return { ok: false, reason: "no_samples", disk: disk, message_ar: "القرص صغير جداً أو خارج الصورة." };
    scan.sort(function (a, b) { return b.c - a.c; });
    let best = scan[0];
    for (let step = 2; step >= 0.25; step /= 2) {
      [-step, step].forEach(function (d) { const g = Object.assign({}, base, { rot: best.rot + d, mirror: best.mirror }), c = ncc(gray, w, h, g, map); if (c !== null && c > best.c) best = { rot: best.rot + d, mirror: best.mirror, c: c }; });
    }
    // Uniqueness: the best rival at least 25° away.
    const rival = scan.filter(function (s) { return s.mirror !== best.mirror || Math.abs(((s.rot - best.rot + 540) % 360) - 180) >= 25; })[0];
    const gap = rival ? best.c - rival.c : best.c;
    const geo = Object.assign({}, base, { rot: ((best.rot % 360) + 360) % 360, mirror: best.mirror });
    const det = ncc(gray, w, h, geo, map, true);
    // Lit fraction expected for this phase (area of the lit part of the disk as seen).
    const expectedLit = Math.max(0.02, info.illumination);
    // Confidence.
    const reasons = [];
    let level = "high";
    if (disk.limb_arc < 0.3) { level = "none"; reasons.push("الشكل لا يطابق قرصاً دائرياً (حافة دائرية " + Math.round(disk.limb_arc * 100) + "٪ فقط)"); }
    const quality = photoQuality(gray, w, h, disk);
    quality.issues.forEach(function (i) { reasons.push(i.ar); });
    if (Math.abs(disk.lit_fraction - expectedLit) > 0.3 && quality.disk_unreliable) { level = "none"; reasons.push("لم نستطع تحديد حجم قرص القمر بدقة لأن الهالة أو الإضاءة الزائدة تخفي حافته، لذلك بدا الجزء المضيء " + Math.round(disk.lit_fraction * 100) + "٪ بدل " + Math.round(expectedLit * 100) + "٪."); }
    else if (Math.abs(disk.lit_fraction - expectedLit) > 0.3) { level = "none"; reasons.push("نسبة الجزء المضيء في الصورة (" + Math.round(disk.lit_fraction * 100) + "٪) لا تطابق طور القمر وقت التصوير (" + Math.round(expectedLit * 100) + "٪)"); }
    if (det.partial < 0.3) { level = "none"; reasons.push("نمط البحار والمرتفعات لا يطابق الخريطة (ارتباط التفاصيل " + det.partial.toFixed(2) + ")"); }
    else if (det.partial < 0.5 && level === "high") { level = "medium"; reasons.push("تطابق التفاصيل متوسط (" + det.partial.toFixed(2) + ")"); }
    if (disk.r < 25) { level = "none"; reasons.push("القرص صغير جداً (" + Math.round(disk.r) + " بكسل نصف قطر): لا يمكن تمييز المعالم"); }

    if (best.c < 0.35) { level = "none"; reasons.push("التشابه مع الخريطة ضعيف (" + best.c.toFixed(2) + ")"); }
    else if (best.c < 0.55 || gap < 0.08) { if (level === "high") level = "medium"; reasons.push("التشابه " + best.c.toFixed(2) + " والفرق عن أقرب اتجاه بديل " + gap.toFixed(2)); }
    if (info.illumination > 0.97 && gap < 0.08) reasons.push("قرب البدر يصعب تحديد الاتجاه من الإضاءة وحدها");
    if (opts.hint && isFinite(opts.hint.rot)) {
      const dd = Math.abs(((geo.rot - opts.hint.rot + 540) % 360) - 180);
      reasons.push("فرق الاتجاه عن حساسات الهاتف " + dd.toFixed(0) + "°");
      if (dd > 30 && level === "high") level = "medium";
    }
    const out = { ok: level !== "none", level: level, ncc: best.c, detail_ncc: det.partial, uniqueness: gap, disk: disk, geo: geo, reasons: reasons, quality: quality, advice_ar: quality.issues.map(function (i) { return i.fix_ar; }), scan_best: scan.slice(0, 3) };
    out.message_ar = level === "none" ? "لا توجد مطابقة موثوقة؛ لن تُعرض أسماء معالم على الصورة." : (level === "high" ? "مطابقة عالية الثقة" : level === "medium" ? "مطابقة متوسطة الثقة" : "مطابقة ضعيفة الثقة");
    return out;
  }

  // Features that can plausibly be seen in the photo. features: [{name, lat, lon, diam_km, ...}].
  function visibleFeatures(result, gray, w, h, features, opts) {
    if (!result || !result.ok || result.level === "low") return [];
    opts = opts || {};
    const geo = result.geo, F = frame(geo), pxPerKm = geo.r / R_MOON, minPx = opts.minPx || 6, out = [];
    const litLevel = result.disk.background + 0.25 * (result.disk.threshold - result.disk.background);
    features.forEach(function (f) {
      if (!f.diam_km) return;
      const q = selenoToImage(f.lat, f.lon, geo, F); if (!q || q.mu < 0.15) return;
      const sizePx = f.diam_km * pxPerKm * Math.sqrt(q.mu); if (sizePx < minPx) return;
      if (incidence(f.lat, f.lon, geo.sun) < 0.03) return; // night side
      const xi = q.x | 0, yi = q.y | 0; if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
      if (gray[yi * w + xi] < litLevel) return; // dark in the photo (shadow, cloud, terminator)
      out.push(Object.assign({}, f, { x: q.x, y: q.y, size_px: sizePx }));
    });
    out.sort(function (a, b) { return b.size_px - a.size_px; });
    return out;
  }

  return { otsu, detectDisk, photoQuality, frame, imageToSeleno, selenoToImage, incidence, renderAt, render, renderRealistic, realisticPixel, ncc, analyze, visibleFeatures, fitCircle };
});
