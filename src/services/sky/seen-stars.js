// «تعرّف على ما تراه الكاميرا»: after a successful plate solve, keep only the objects that were
// actually found in the camera frame, so the overlay names what the camera saw — not the whole catalogue.
// Pure functions (no DOM) so the rules can be tested.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SeenStars = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const MAX_AGE_S = 600; // labels from one photo are kept 10 min, then the user is asked to identify again

  // Planets are not in the star catalogue match; a planet counts as seen only if a detected light lies within
  // tolPx of its predicted position (after the plate-solve correction) and that light was not already a star.
  function planetHits(planets, sources, usedXY, tolPx) {
    const tol = tolPx || 6, used = usedXY || [];
    return (planets || []).filter(function (p) {
      return isFinite(p.x) && isFinite(p.y) && (sources || []).some(function (s) {
        if (Math.hypot(s.x - p.x, s.y - p.y) > tol) return false;
        return !used.some(function (u) { return Math.hypot(u.x - s.x, u.y - s.y) < 1.5; });
      });
    }).map(function (p) { return p.id; });
  }

  // solve: StarMatch.solve result ({ ok, inliers, matches:[{id,x,y}] }); detected: number of lights in the frame.
  function build(solve, detected, planetIds, errDeg, nowMs) {
    if (!solve || !solve.ok || !Array.isArray(solve.matches) || !solve.matches.length) return null;
    const ids = []; solve.matches.forEach(function (m) { if (ids.indexOf(m.id) < 0) ids.push(m.id); });
    const planets = (planetIds || []).slice();
    return { t: nowMs, starIds: ids, planetIds: planets, detected: detected, unknown: Math.max(0, detected - ids.length - planets.length), errDeg: errDeg };
  }
  function isFresh(seen, nowMs) { return !!seen && (nowMs - seen.t) / 1000 <= MAX_AGE_S; }

  // Arabic count agreement: نجم واحد، نجمان، 3–10 نجوم، 11+ نجماً.
  function starsAr(n) { return n === 1 ? "نجم واحد" : n === 2 ? "نجمان" : n >= 3 && n <= 10 ? n + " نجوم" : n + " نجماً"; }
  function planetsAr(n) { return n === 1 ? "كوكب واحد" : n === 2 ? "كوكبان" : n >= 3 && n <= 10 ? n + " كواكب" : n + " كوكباً"; }
  function summary(seen, nowMs, onScreen) {
    if (!seen) return "";
    const age = Math.round((nowMs - seen.t) / 1000);
    let s = "تعرّفنا من صورة الكاميرا على " + starsAr(seen.starIds.length) + (seen.planetIds.length ? " و" + planetsAr(seen.planetIds.length) : "") +
      " (خطأ المطابقة ≈ " + (isFinite(seen.errDeg) ? seen.errDeg.toFixed(2) : "?") + "°) قبل " + (age < 60 ? age + " ث" : Math.round(age / 60) + " د") + ".";
    if (seen.unknown) s += " " + seen.unknown + " نقطة ضوئية أخرى لم تُعرف (قد تكون نجوماً خافتة أو طائرات أو أضواء).";
    if (onScreen === 0) s += " وجّه الكاميرا إلى المنطقة التي صوّرتها، أو اضغط «تعرّف» من جديد.";
    return s;
  }
  return { MAX_AGE_S, planetHits, build, isFresh, summary, starsAr };
});
