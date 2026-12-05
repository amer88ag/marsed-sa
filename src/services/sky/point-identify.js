// «وجّه الجوال لتعرف»: which object is nearest the centre of the camera view.
// Pure geometry on horizontal coordinates; the AR page feeds it stars, planets, the Moon and (opt-in) satellites.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PointIdentify = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const R = Math.PI / 180;
  // Great-circle separation between two horizontal directions (degrees).
  function separation(alt1, az1, alt2, az2) {
    const c = Math.sin(alt1 * R) * Math.sin(alt2 * R) + Math.cos(alt1 * R) * Math.cos(alt2 * R) * Math.cos((az1 - az2) * R);
    return Math.acos(Math.max(-1, Math.min(1, c))) / R;
  }
  // Capture radius grows with the field of view so a wide view is not too strict.
  function radiusFor(fovDeg) { return Math.max(2, Math.min(8, (fovDeg || 60) / 12)); }
  // Bright objects win ties: the effective distance is reduced for brighter magnitudes, and the Moon/planets/satellites get priority.
  const PRIORITY = { moon: 3, planet: 1.5, satellite: 1.5, star: 0 };
  function score(c, sep) {
    const mag = c.mag === null || c.mag === undefined ? 3 : c.mag;
    return sep - Math.min(0.5, 0.1 * Math.max(0, 4 - mag)) - (PRIORITY[c.kind] || 0) * 0.3;
  }
  // candidates: [{kind, alt, az, mag, label, ...}]; centre: {alt, az}. Returns {best, others, radius} or {best:null}.
  function identify(candidates, centre, fovDeg) {
    const radius = radiusFor(fovDeg), hits = [];
    candidates.forEach(function (c) {
      if (!c || !isFinite(c.alt) || !isFinite(c.az) || c.alt < -1) return;
      const sep = separation(centre.alt, centre.az, c.alt, c.az);
      const lim = c.kind === "moon" ? radius + 0.5 : radius;
      if (sep <= lim) hits.push(Object.assign({}, c, { separation: sep, score: score(c, sep) }));
    });
    hits.sort(function (a, b) { return a.score - b.score; });
    return { best: hits[0] || null, others: hits.slice(1, 4), radius: radius };
  }
  // How much to trust an identification. Never "certain": the best case is a recent plate solve.
  //  high      — the camera image was matched to the star catalogue recently and the object sits well inside the error
  //  ambiguous — another object is almost as close to the centre
  //  approx    — compass/gyro only (can be off by several degrees)
  // match: { ageSec, errDeg } from the last successful plate solve, or null.
  // match: { ageSec, errDeg, inliers }.
  function confidence(result, match) {
    if (!result || !result.best) return null;
    const b = result.best, o = result.others[0];
    // A plate solve counts only if it is recent, used enough stars and has a small residual.
    const goodMatch = match && match.ageSec <= 120 && (match.inliers === undefined || match.inliers >= 6) && isFinite(match.errDeg) && match.errDeg <= 0.6;
    const tight = goodMatch && b.separation <= Math.max(1, 3 * match.errDeg);
    const rival = o && (o.separation - b.separation) < 0.7 && b.kind !== "moon";
    if (tight && !(o && o.separation <= 1)) return { level: "high", ar: "عالية — بعد مطابقة صورة النجوم", note: "طابقنا صورة الكاميرا بفهرس النجوم قبل " + Math.round(match.ageSec) + " ث" + (match.inliers ? " باستخدام " + match.inliers + " نجوم" : "") + " (خطأ المطابقة ≈ " + match.errDeg.toFixed(2) + "°)." };
    if (rival) return { level: "ambiguous", ar: "غير مؤكد — أكثر من جرم قريب", note: "يوجد جرم آخر قريب جداً من الدائرة؛ قرّب الدائرة أو اضغط «تأكيد بالصورة»." };
    return { level: "approx", ar: "تقريبي — من بوصلة الجوال", note: "يعتمد على البوصلة والحساسات وقد يخطئ بضع درجات. للتأكيد اضغط «تأكيد بالصورة» في سماء مظلمة." };
  }
  return { separation, radiusFor, identify, confidence };
});
