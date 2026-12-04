// Phone pose → where the back camera points (altitude, azimuth, roll), from DeviceOrientation events.
// W3C DeviceOrientation: R = Rz(alpha)·Rx(beta)·Ry(gamma) rotates device axes (x right, y top of the
// device, z out of the screen) into the Earth frame (x east, y north, z up). The back camera looks along
// device −z. alpha is referenced to north only for absolute events (Android "deviceorientationabsolute");
// iOS gives webkitCompassHeading instead, so the heading is corrected with it.
// Magnetometer headings are referenced to magnetic north; true azimuth = magnetic + declination.
// A compass alone is not accurate enough to identify stars: the user can calibrate on a known star,
// and the image star-matcher refines the heading further.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DevicePose = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  function matrix(alpha, beta, gamma) {
    const a = alpha * D2R, b = beta * D2R, g = gamma * D2R;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    // Rz(a)·Rx(b)·Ry(g)
    return [
      [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg],
      [sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg],
      [-cb * sg, sb, cb * cg],
    ];
  }
  function apply(R, v) { return [R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]]; }
  function norm(v) { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function wrap(d) { return ((d % 360) + 360) % 360; }

  // Camera pose from Euler angles. screenAngle = screen.orientation.angle (0, 90, 180, 270).
  // headingOffset (deg) is added to the azimuth (declination, compass correction and calibration).
  function pose(alpha, beta, gamma, screenAngle, headingOffset) {
    if (![alpha, beta, gamma].every(isFinite)) return null;
    const R = matrix(alpha, beta, gamma);
    const f = apply(R, [0, 0, -1]);
    const t = (screenAngle || 0) * D2R;
    const up = norm(apply(R, [Math.sin(t), Math.cos(t), 0]));
    const alt = Math.asin(Math.max(-1, Math.min(1, f[2]))) * R2D;
    const az = wrap(Math.atan2(f[0], f[1]) * R2D + (headingOffset || 0));
    // Roll: angle from the "zenith-up" direction to the screen-up direction, around the view axis.
    let zUp = [-f[2] * f[0], -f[2] * f[1], 1 - f[2] * f[2]];
    const zl = Math.hypot(zUp[0], zUp[1], zUp[2]);
    let roll = 0;
    if (zl > 1e-6) { zUp = [zUp[0] / zl, zUp[1] / zl, zUp[2] / zl]; roll = Math.atan2(dot(cross(zUp, up), f), dot(zUp, up)) * R2D; }
    return { alt: alt, az: az, roll: roll, raw_az: wrap(Math.atan2(f[0], f[1]) * R2D) };
  }

  // iOS: webkitCompassHeading is the compass heading (clockwise from magnetic north). Its relation to the
  // device frame is taken from the same matrix: the offset that makes our raw heading match it.
  // Uses the camera direction when the phone is held up (|beta| ≥ 45°), else the top edge.
  function iosOffset(alpha, beta, gamma, webkitHeading) {
    if (!isFinite(webkitHeading)) return null;
    const R = matrix(alpha, beta, gamma);
    const dir = Math.abs(beta) >= 45 ? apply(R, [0, 0, -1]) : apply(R, [0, 1, 0]);
    if (Math.hypot(dir[0], dir[1]) < 0.2) return null; // pointing straight up/down: heading undefined
    const raw = wrap(Math.atan2(dir[0], dir[1]) * R2D);
    return ((webkitHeading - raw + 540) % 360) - 180;
  }

  // Circular mean smoothing for noisy headings (keeps 359°/1° continuity).
  function smoothAngle(prev, next, k) {
    if (prev === null || prev === undefined || !isFinite(prev)) return next;
    const d = ((next - prev + 540) % 360) - 180;
    return wrap(prev + d * (k === undefined ? 0.2 : k));
  }

  // Calibration on a known object: the user centres it; the azimuth/altitude errors become offsets.
  function calibrate(measured, truth) {
    return { d_az: ((truth.az - measured.az + 540) % 360) - 180, d_alt: truth.alt - measured.alt };
  }

  // A calibration is a small correction of the sensors. Tilt (altitude) comes straight from the
  // accelerometer and is good to a few degrees, so a large altitude or roll offset means the user
  // confirmed on the wrong object or an image match was false. Azimuth may be far off only when the
  // browser gives no north reference.
  const CAL_LIMITS = Object.freeze({ alt: 8, roll: 15, az: 30, maxAgeMin: 30 });
  function checkCalibration(c, hasCompass) {
    if (!c) return { ok: true };
    if (Math.abs(c.d_alt || 0) > CAL_LIMITS.alt) return { ok: false, ar: "تصحيح الارتفاع " + Math.round(c.d_alt) + "° أكبر من المعقول (الحد " + CAL_LIMITS.alt + "°)" };
    if (Math.abs(c.d_roll || 0) > CAL_LIMITS.roll) return { ok: false, ar: "تصحيح الميلان " + Math.round(c.d_roll) + "° أكبر من المعقول (الحد " + CAL_LIMITS.roll + "°)" };
    if (hasCompass && Math.abs(c.d_az || 0) > CAL_LIMITS.az) return { ok: false, ar: "تصحيح الاتجاه " + Math.round(c.d_az) + "° أكبر من المعقول لبوصلة تعمل (الحد " + CAL_LIMITS.az + "°)" };
    return { ok: true };
  }
  // Stored calibrations expire: they belong to one session, place and way of holding the phone.
  function restoreCalibration(stored, now) {
    const age = (now || Date.now()) - (stored && stored.t);
    // Policy: drop anything without a time, from the future (clock changed), older than maxAgeMin, or with non-numeric parts.
    if (!stored || !isFinite(stored.t) || !(age >= -60000) || age > CAL_LIMITS.maxAgeMin * 60000) return null;
    if (!["d_alt", "d_az", "d_roll"].every(function (k) { return stored[k] === undefined || isFinite(stored[k]); }) || !isFinite(stored.d_alt) || !isFinite(stored.d_az)) return null;
    return checkCalibration(stored, false).ok ? stored : null;
  }

  return { matrix, pose, iosOffset, smoothAngle, calibrate, checkCalibration, restoreCalibration, CAL_LIMITS };
});
