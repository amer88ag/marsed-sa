// Compass maths for the «البوصلة» page: tilt-aware heading, true north, Qibla, calibration on the Sun/Moon.
// Headings from DeviceOrientation are magnetic (Android absolute alpha, iOS webkitCompassHeading);
// true north = magnetic + declination (WMM2025). A phone magnetometer is typically good to a few degrees
// at best and can be off by tens of degrees near metal, so the page offers calibration on the Sun's
// shadow or on the Moon, which are known exactly from ephemerides.
(function (root, factory) {
  const P = (root && root.DevicePose) || (typeof require === "function" ? require("./device-pose.js") : null);
  const api = factory(P);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Compass = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (P) {
  "use strict";
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const KAABA = Object.freeze({ lat: 21.422487, lon: 39.826206 });
  function wrap(d) { return ((d % 360) + 360) % 360; }
  function diff(a, b) { return ((a - b + 540) % 360) - 180; }

  // Raw heading in the alpha frame. Phone lying flat (screen up, tilt < 45°): direction of the top edge
  // (adjusted for screen rotation). Phone held up: direction the back camera looks.
  function rawHeading(alpha, beta, gamma, screenAngle) {
    if (![alpha, beta, gamma].every(isFinite)) return null;
    const R = P.matrix(alpha, beta, gamma), apply = function (v) { return [R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]]; };
    const n = apply([0, 0, 1]), tilt = Math.acos(Math.max(-1, Math.min(1, Math.abs(n[2])))) * R2D;
    const t = (screenAngle || 0) * D2R, flat = tilt < 45;
    const dir = flat ? apply([Math.sin(t), Math.cos(t), 0]) : apply([0, 0, -1]);
    const h = Math.hypot(dir[0], dir[1]);
    if (h < 0.2) return { heading: null, mode: flat ? "flat" : "upright", tilt_deg: tilt };
    return { heading: wrap(Math.atan2(dir[0], dir[1]) * R2D), mode: flat ? "flat" : "upright", tilt_deg: tilt, face_down: n[2] < 0 };
  }

  // Initial great-circle bearing from (lat1, lon1) to (lat2, lon2), degrees from true north.
  function bearing(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * D2R, p2 = lat2 * D2R, dl = (lon2 - lon1) * D2R;
    return wrap(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * R2D);
  }
  function qibla(lat, lon) { return bearing(lat, lon, KAABA.lat, KAABA.lon); }
  // Largest change of the Qibla bearing anywhere inside a square of ±halfDeg around (lat, lon):
  // how much the 0.1° location rounding (halfDeg 0.05) can move the Qibla direction.
  function qiblaUncertainty(lat, lon, halfDeg) {
    const q0 = qibla(lat, lon), h = halfDeg === undefined ? 0.05 : halfDeg; let m = 0;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      if (Math.abs(i) !== 4 && Math.abs(j) !== 4) continue; // edge of the square
      m = Math.max(m, Math.abs(diff(qibla(lat + i * h / 4, lon + j * h / 4), q0)));
    }
    return m;
  }
  function distanceKm(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * D2R, p2 = lat2 * D2R, dp = p2 - p1, dl = (lon2 - lon1) * D2R;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  // Calibration: the user lines the phone up with a reference whose true azimuth is known.
  //  shadow: phone flat, top edge pointing along the shadow of a vertical object → true heading = sun az + 180
  //  moon:   phone held up, Moon centred in the camera → true heading = moon az
  function referenceAzimuth(kind, sunAz, moonAz) { return kind === "shadow" ? wrap(sunAz + 180) : moonAz; }
  function calibrationOffset(measuredTrue, referenceAz) { return diff(referenceAz, measuredTrue); }

  // Stability of recent readings: circular standard deviation (degrees).
  function circularStd(list) {
    if (!list.length) return null;
    let s = 0, c = 0; list.forEach(function (d) { s += Math.sin(d * D2R); c += Math.cos(d * D2R); });
    const R = Math.hypot(s, c) / list.length;
    return R >= 1 ? 0 : Math.sqrt(-2 * Math.log(R)) * R2D;
  }
  // Plain-language quality from iOS accuracy (degrees, −1 = invalid) and/or reading spread.
  function quality(iosAccuracy, spreadDeg) {
    if (iosAccuracy !== null && iosAccuracy !== undefined && iosAccuracy < 0) return { id: "bad", ar: "البوصلة غير معايرة — حرّك الجوال على شكل 8" };
    const acc = isFinite(iosAccuracy) && iosAccuracy >= 0 ? iosAccuracy : null;
    if (spreadDeg !== null && spreadDeg > 6) return { id: "bad", ar: "قراءات متذبذبة — ابتعد عن المعادن والسيارات والأجهزة" };
    if (acc !== null && acc > 20) return { id: "bad", ar: "دقة ضعيفة (±" + Math.round(acc) + "°) — حرّك الجوال على شكل 8" };
    if (acc !== null && acc > 10) return { id: "fair", ar: "دقة متوسطة (±" + Math.round(acc) + "°)" };
    if (acc !== null) return { id: "good", ar: "دقة الجهاز ±" + Math.round(acc) + "°" };
    return { id: "unknown", ar: "المتصفح لا يذكر دقة البوصلة؛ عايِرها بالظل أو القمر للتأكد" };
  }
  const NAMES = ["شمال", "شمال شمال شرق", "شمال شرق", "شرق شمال شرق", "شرق", "شرق جنوب شرق", "جنوب شرق", "جنوب جنوب شرق", "جنوب", "جنوب جنوب غرب", "جنوب غرب", "غرب جنوب غرب", "غرب", "غرب شمال غرب", "شمال غرب", "شمال شمال غرب"];
  function name16(az) { return NAMES[Math.round(wrap(az) / 22.5) % 16]; }

  return { KAABA, wrap, diff, rawHeading, bearing, qibla, qiblaUncertainty, distanceKm, referenceAzimuth, calibrationOffset, circularStd, quality, name16 };
});
