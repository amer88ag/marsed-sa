// Moon facts for a time and place, computed locally with Astronomy Engine (vendor/astronomy-engine).
// Phase, illumination, age, distance, apparent diameter, altitude/azimuth, rise/transit/set, the next
// hours' path, eclipses, libration, and the geometry needed to render or recognise the disk:
// position angle of the bright limb (χ), of the lunar north pole (P), the parallactic angle (q),
// and the selenographic sub-Earth and sub-solar points.
(function (root, factory) {
  const A = (root && root.Astronomy) || (typeof require === "function" ? require("../../../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js") : null);
  const api = factory(A);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MoonAstro = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (A) {
  "use strict";
  if (!A) throw new Error("Astronomy Engine is required");
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, AU_KM = 149597870.7, R_MOON_KM = 1737.4, SYNODIC = 29.530588853;
  const PHASES = ["محاق", "هلال متزايد", "تربيع أول", "أحدب متزايد", "بدر", "أحدب متناقص", "تربيع ثانٍ", "هلال متناقص"];
  function phaseName(deg) { return PHASES[Math.floor(((deg + 22.5) % 360) / 45)]; }

  // Position angle (deg, from celestial north toward east) of point 2 seen from point 1 (RA/Dec in degrees).
  function positionAngle(ra1, dec1, ra2, dec2) {
    const a1 = ra1 * D2R, d1 = dec1 * D2R, a2 = ra2 * D2R, d2 = dec2 * D2R;
    const y = Math.cos(d2) * Math.sin(a2 - a1), x = Math.sin(d2) * Math.cos(d1) - Math.cos(d2) * Math.sin(d1) * Math.cos(a2 - a1);
    return ((Math.atan2(y, x) * R2D) + 360) % 360;
  }

  // Age in days since the previous new Moon.
  function age(date) {
    const t = A.MakeTime(date);
    let nm = A.SearchMoonPhase(0, t.AddDays(-SYNODIC - 1), SYNODIC + 2), last = null;
    while (nm && nm.ut <= t.ut) { last = nm; nm = A.SearchMoonPhase(0, nm.AddDays(1), SYNODIC + 2); }
    return last ? { days: t.ut - last.ut, last_new: last.date.toISOString(), next_new: nm ? nm.date.toISOString() : null } : null;
  }

  // IAU WGCCRE lunar pole (J2000), without the small periodic terms (≤ ~0.1° on P).
  const POLE_RA = 269.9949, POLE_DEC = 66.5392;

  function info(date, obs) {
    const t = A.MakeTime(date), B = A.Body.Moon;
    const ill = A.Illumination(B, t), phase = A.MoonPhase(t), lib = A.Libration(t);
    const eqd = A.Equator(B, t, obs, true, true), hor = A.Horizon(t, obs, eqd.ra, eqd.dec, "normal");
    const eqj = A.Equator(B, t, obs, false, true), sunj = A.Equator(A.Body.Sun, t, obs, false, true);
    const distTopo = eqd.dist * AU_KM;
    const brightLimbPA = positionAngle(eqj.ra * 15, eqj.dec, sunj.ra * 15, sunj.dec);
    const poleRotation = A.Rotation_EQJ_EQD(t);
    const pv = A.RotateVector(poleRotation, A.VectorFromSphere(new A.Spherical(POLE_DEC, POLE_RA, 1), t)), ps = A.EquatorFromVector(pv);
    const axisPA = positionAngle(eqd.ra * 15, eqd.dec, ps.ra * 15, ps.dec);
    // Parallactic angle: turns "celestial north" into "toward the zenith" on the sky.
    const gst = A.SiderealTime(t), lha = ((gst + obs.longitude / 15 - eqd.ra) * 15) * D2R, phi = obs.latitude * D2R, dec = eqd.dec * D2R;
    const q = Math.atan2(Math.sin(lha), Math.tan(phi) * Math.cos(dec) - Math.sin(dec) * Math.cos(lha)) * R2D;
    const ag = age(date);
    return {
      time: t.date.toISOString(), phase_deg: phase, phase_ar: phaseName(phase), waxing: phase < 180,
      illumination: ill.phase_fraction, phase_angle: ill.phase_angle, mag: ill.mag,
      age_days: ag ? ag.days : null, last_new: ag ? ag.last_new : null, next_new: ag ? ag.next_new : null,
      dist_km_geocentric: lib.dist_km, dist_km: distTopo, diam_deg: 2 * Math.asin(R_MOON_KM / distTopo) * R2D, diam_deg_geocentric: lib.diam_deg,
      alt: hor.altitude, az: hor.azimuth, ra: eqd.ra * 15, dec: eqd.dec,
      libration: { lat: lib.elat, lon: lib.elon }, bright_limb_pa: brightLimbPA, axis_pa: axisPA, parallactic: q,
      subsolar: subsolar(t, lib),
    };
  }

  // Selenographic sub-solar point. Uses the Sun–Moon geometry in the Moon's IAU frame, then aligns the
  // frame's longitude with Astronomy Engine's sub-Earth libration (removes the periodic-term error in W).
  function subsolar(t, lib) {
    const d = t.tt; // days since J2000 TT
    const W = (38.3213 + 13.17635815 * d) * D2R, a = POLE_RA * D2R, de = POLE_DEC * D2R;
    // Body-fixed axes in J2000 equatorial coordinates.
    const zhat = [Math.cos(de) * Math.cos(a), Math.cos(de) * Math.sin(a), Math.sin(de)];
    const node = [-Math.sin(a), Math.cos(a), 0]; // direction of the ascending node of the equator
    const nxz = [zhat[1] * node[2] - zhat[2] * node[1], zhat[2] * node[0] - zhat[0] * node[2], zhat[0] * node[1] - zhat[1] * node[0]];
    const xhat = [0, 1, 2].map(function (i) { return node[i] * Math.cos(W) + nxz[i] * Math.sin(W); });
    const yhat = [zhat[1] * xhat[2] - zhat[2] * xhat[1], zhat[2] * xhat[0] - zhat[0] * xhat[2], zhat[0] * xhat[1] - zhat[1] * xhat[0]];
    const moon = A.GeoVector(A.Body.Moon, t, true), sun = A.GeoVector(A.Body.Sun, t, true);
    const toSun = [sun.x - moon.x, sun.y - moon.y, sun.z - moon.z], toEarth = [-moon.x, -moon.y, -moon.z];
    const sel = function (v) { const n = Math.hypot(v[0], v[1], v[2]); const x = (v[0] * xhat[0] + v[1] * xhat[1] + v[2] * xhat[2]) / n, y = (v[0] * yhat[0] + v[1] * yhat[1] + v[2] * yhat[2]) / n, z = (v[0] * zhat[0] + v[1] * zhat[1] + v[2] * zhat[2]) / n; return { lat: Math.asin(z) * R2D, lon: Math.atan2(y, x) * R2D }; };
    const s = sel(toSun), e = sel(toEarth), shift = lib.elon - e.lon;
    let lon = s.lon + shift; lon = ((lon + 540) % 360) - 180;
    return { lat: s.lat, lon: lon, model_sub_earth: e, frame_shift_deg: ((shift + 540) % 360) - 180 };
  }

  function riseSet(obs, date) {
    // Events for the local day around `date` (search from 12 h before).
    const t0 = A.MakeTime(new Date(date.getTime() - 12 * 3600000)), B = A.Body.Moon, iso = function (x) { return x ? x.date.toISOString() : null; };
    const rise = A.SearchRiseSet(B, obs, +1, t0, 1.5), set = A.SearchRiseSet(B, obs, -1, t0, 1.5), tr = A.SearchHourAngle(B, obs, 0, t0, +1);
    return { rise: iso(rise), set: iso(set), transit: iso(tr.time), transit_alt: tr.hor.altitude };
  }

  function path(obs, from, hours, stepMin) {
    const out = [], step = (stepMin || 30) * 60000;
    for (let k = 0; k <= hours * 60 / (stepMin || 30); k++) {
      const t = A.MakeTime(new Date(from.getTime() + k * step)), eq = A.Equator(A.Body.Moon, t, obs, true, true), h = A.Horizon(t, obs, eq.ra, eq.dec, "normal");
      out.push({ time: t.date.toISOString(), alt: h.altitude, az: h.azimuth });
    }
    return out;
  }

  const KIND_AR = { penumbral: "شبه ظلي", partial: "جزئي", total: "كلي", annular: "حلقي" };
  // Next lunar and solar eclipses; lunar visibility from `obs` = Moon above the horizon at some phase.
  function eclipses(obs, date, count) {
    const t = A.MakeTime(date), out = { lunar: [], solar_local: [], solar_global: [] };
    let e = A.SearchLunarEclipse(t);
    for (let i = 0; i < (count || 3); i++) {
      const alt = function (min) { const tt = e.peak.AddDays(min / 1440), eq = A.Equator(A.Body.Moon, tt, obs, true, true); return A.Horizon(tt, obs, eq.ra, eq.dec, "normal").altitude; };
      // Sample the Moon's altitude through each phase: the eclipse "is visible" only for the phases seen above the horizon.
      const up = function (half) { if (!half) return false; for (let m = -half; m <= half; m += Math.max(2, half / 10)) if (alt(m) > 0) return true; return alt(half) > 0; };
      const totalUp = up(e.sd_total), partialUp = up(e.sd_partial), penUp = up(e.sd_penum);
      out.lunar.push({ kind: e.kind, kind_ar: KIND_AR[e.kind], peak: e.peak.date.toISOString(), partial_min: 2 * e.sd_partial, total_min: 2 * e.sd_total, penumbral_min: 2 * e.sd_penum,
        moon_alt_at_peak: alt(0), total_visible: totalUp, partial_visible: partialUp, penumbral_visible: penUp,
        visibility_ar: totalUp ? "الخسوف الكلي يُرى من موقعك" : partialUp ? "المرحلة الجزئية تُرى من موقعك" : penUp ? "تُرى فقط مرحلة شبه الظل الخافتة" : "لا يُرى من موقعك (القمر تحت الأفق)" });
      e = A.NextLunarEclipse(e.peak);
    }
    let l = A.SearchLocalSolarEclipse(t, obs);
    for (let i = 0; i < (count || 3); i++) { out.solar_local.push({ kind: l.kind, kind_ar: KIND_AR[l.kind], peak: l.peak.time.date.toISOString(), obscuration: l.obscuration, sun_alt_at_peak: l.peak.altitude }); l = A.NextLocalSolarEclipse(l.peak.time, obs); }
    let g = A.SearchGlobalSolarEclipse(t);
    for (let i = 0; i < (count || 3); i++) { out.solar_global.push({ kind: g.kind, kind_ar: KIND_AR[g.kind], peak: g.peak.date.toISOString(), lat: g.latitude === undefined ? null : g.latitude, lon: g.longitude === undefined ? null : g.longitude }); g = A.NextGlobalSolarEclipse(g.peak); }
    return out;
  }

  return { info, age, riseSet, path, eclipses, positionAngle, phaseName, subsolar, R_MOON_KM, SYNODIC, KIND_AR };
});
