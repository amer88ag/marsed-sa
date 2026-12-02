// Geometry for animating an eclipse as seen from a site (Astronomy Engine positions):
//  • solar: the Moon's disk crossing the Sun's (topocentric, so the local magnitude is right),
//  • lunar: the Moon crossing the Earth's penumbra and umbra (shadow radii per Danjon / Meeus ch. 54,
//    with the usual 1/50 atmospheric enlargement), plus whether the Moon is above the horizon.
// Every frame is computed; the page shows it as a simulation, not a photograph.
(function (root, factory) {
  const A = (root && root.Astronomy) || (typeof require === "function" ? require("../../../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js") : null);
  const api = factory(A);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.EclipseSim = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (A) {
  "use strict";
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, AU_KM = 149597870.7, R_SUN = 695700, R_MOON = 1737.4, R_EARTH = 6378.137;

  function topo(body, t, obs) {
    const eq = A.Equator(A.Body[body], t, obs, true, true), h = A.Horizon(t, obs, eq.ra, eq.dec, "normal");
    return { ra: eq.ra * 15, dec: eq.dec, dist_km: eq.dist * AU_KM, alt: h.altitude, az: h.azimuth };
  }
  // Offset of (ra2, dec2) from (ra1, dec1) on the sky, degrees, x toward east (left on the sky), y north.
  function offset(ra1, dec1, ra2, dec2) {
    const a1 = ra1 * D2R, d1 = dec1 * D2R, a2 = ra2 * D2R, d2 = dec2 * D2R;
    const c = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(a2 - a1);
    return { x: Math.cos(d2) * Math.sin(a2 - a1) / c * R2D, y: (Math.cos(d1) * Math.sin(d2) - Math.sin(d1) * Math.cos(d2) * Math.cos(a2 - a1)) / c * R2D };
  }
  // Fraction of the Sun's disk covered by the Moon (areas of two circles).
  function obscuration(rs, rm, d) {
    if (d >= rs + rm) return 0;
    if (d <= Math.abs(rm - rs)) return rm >= rs ? 1 : (rm * rm) / (rs * rs);
    const a = rs * rs * Math.acos((d * d + rs * rs - rm * rm) / (2 * d * rs)) + rm * rm * Math.acos((d * d + rm * rm - rs * rs) / (2 * d * rm))
      - 0.5 * Math.sqrt((-d + rs + rm) * (d + rs - rm) * (d - rs + rm) * (d + rs + rm));
    return a / (Math.PI * rs * rs);
  }

  function solarFrame(date, obs) {
    const t = A.MakeTime(date), s = topo("Sun", t, obs), m = topo("Moon", t, obs);
    const rs = Math.asin(R_SUN / s.dist_km) * R2D, rm = Math.asin(R_MOON / m.dist_km) * R2D, o = offset(s.ra, s.dec, m.ra, m.dec), d = Math.hypot(o.x, o.y);
    return { time: t.date.toISOString(), sun: { alt: s.alt, az: s.az, r: rs }, moon: { dx: o.x, dy: o.y, r: rm }, separation: d, obscuration: obscuration(rs, rm, d), sun_up: s.alt > -0.83 };
  }

  // Shadow cone radii at the Moon's distance (degrees), geocentric.
  function shadowRadii(t) {
    const s = A.GeoVector(A.Body.Sun, t, true), m = A.GeoVector(A.Body.Moon, t, true);
    const ds = Math.hypot(s.x, s.y, s.z) * AU_KM, dm = Math.hypot(m.x, m.y, m.z) * AU_KM;
    const piM = Math.asin(R_EARTH / dm), piS = Math.asin(R_EARTH / ds), sS = Math.asin(R_SUN / ds);
    return { umbra: 1.02 * (piM - sS + piS) * R2D, penumbra: 1.02 * (piM + sS + piS) * R2D, moon_r: Math.asin(R_MOON / dm) * R2D };
  }
  function lunarFrame(date, obs) {
    const t = A.MakeTime(date), s = A.EquatorFromVector(A.GeoVector(A.Body.Sun, t, true)), m = A.EquatorFromVector(A.GeoVector(A.Body.Moon, t, true));
    const anti = { ra: (s.ra * 15 + 180) % 360, dec: -s.dec }, o = offset(anti.ra, anti.dec, m.ra * 15, m.dec), r = shadowRadii(t);
    const d = Math.hypot(o.x, o.y), mt = topo("Moon", t, obs);
    // Umbral magnitude: fraction of the Moon's diameter inside the umbra.
    const umag = (r.umbra + r.moon_r - d) / (2 * r.moon_r), pmag = (r.penumbra + r.moon_r - d) / (2 * r.moon_r);
    return { time: t.date.toISOString(), shadow: r, moon: { dx: o.x, dy: o.y, r: r.moon_r, alt: mt.alt, az: mt.az }, umbral_magnitude: umag, penumbral_magnitude: pmag, moon_up: mt.alt > 0 };
  }

  // Frames over an eclipse: start→end around the peak (minutes), `n` steps.
  function solarSequence(obs, peakIso, halfMin, n) {
    const p = Date.parse(peakIso), out = [];
    for (let i = 0; i <= n; i++) out.push(solarFrame(new Date(p + (-halfMin + 2 * halfMin * i / n) * 60000), obs));
    return out;
  }
  function lunarSequence(obs, peakIso, halfMin, n) {
    const p = Date.parse(peakIso), out = [];
    for (let i = 0; i <= n; i++) out.push(lunarFrame(new Date(p + (-halfMin + 2 * halfMin * i / n) * 60000), obs));
    return out;
  }

  // Next solar eclipse that is visible from the site (Sun above the horizon at some phase) and the next lunar one.
  function next(obs, from) {
    const t = A.MakeTime(from);
    let s = A.SearchLocalSolarEclipse(t, obs), n = 0;
    while (s && n++ < 20 && !(s.partial_begin && (s.peak.altitude > 0 || s.partial_begin.altitude > 0 || s.partial_end.altitude > 0))) s = A.NextLocalSolarEclipse(s.peak.time, obs);
    let l = A.SearchLunarEclipse(t);
    const solar = s ? { kind: s.kind, peak: s.peak.time.date.toISOString(), begin: s.partial_begin.time.date.toISOString(), end: s.partial_end.time.date.toISOString(),
      total_begin: s.total_begin ? s.total_begin.time.date.toISOString() : null, total_end: s.total_end ? s.total_end.time.date.toISOString() : null, obscuration: s.obscuration, sun_alt_peak: s.peak.altitude } : null;
    const lunar = l ? { kind: l.kind, peak: l.peak.date.toISOString(), half_penumbral_min: l.sd_penum, half_partial_min: l.sd_partial, half_total_min: l.sd_total } : null;
    return { solar: solar, lunar: lunar };
  }

  return { solarFrame, lunarFrame, solarSequence, lunarSequence, obscuration, shadowRadii, next, offset };
});
