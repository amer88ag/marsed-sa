// Crescent (hilal) visibility on a given evening, by two published criteria:
//  • Yallop (1997), NAO Technical Note 69: q = (ARCV − (11.8371 − 6.3226 W′ + 0.7319 W′² − 0.1018 W′³)) / 10,
//    ARCV geocentric, W′ topocentric crescent width (arcmin); classes A–F.
//  • Odeh (2004), Experimental Astronomy 18:39–64: V = ARCV − (−0.1018 W³ + 0.7319 W² − 6.3226 W + 7.1651),
//    ARCV and W topocentric; zones A–D.
// Both evaluated at Yallop's "best time" Tb = sunset + 4/9 × lag (lag = moonset − sunset), airless altitudes.
// This is an ASTRONOMICAL ESTIMATE, not a sighting and not an official announcement.
(function (root, factory) {
  const A = (root && root.Astronomy) || (typeof require === "function" ? require("../../../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js") : null);
  const api = factory(A);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Crescent = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (A) {
  "use strict";
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, AU_KM = 149597870.7, R_MOON = 1737.4;

  const YALLOP = [
    { id: "A", min: 0.216, ar: "سهلة الرؤية بالعين المجردة" },
    { id: "B", min: -0.014, ar: "تُرى بالعين في ظروف جوية مثالية" },
    { id: "C", min: -0.160, ar: "قد تحتاج إلى منظار لتحديد موقعها ثم تُرى بالعين" },
    { id: "D", min: -0.232, ar: "تُرى بالمنظار أو التلسكوب فقط" },
    { id: "E", min: -0.293, ar: "لا تُرى حتى بالتلسكوب" },
    { id: "F", min: -Infinity, ar: "لا تُرى (تحت حد دانجون)" },
  ];
  const ODEH = [
    { id: "A", min: 5.65, ar: "تُرى بالعين المجردة" },
    { id: "B", min: 2.0, ar: "تُرى بالأجهزة البصرية، وقد تُرى بالعين" },
    { id: "C", min: -0.96, ar: "تُرى بالأجهزة البصرية فقط" },
    { id: "D", min: -Infinity, ar: "لا تُرى بالأجهزة البصرية ولا بالعين" },
  ];
  function classify(table, v) { for (let i = 0; i < table.length; i++) if (v > table[i].min || (table[i].min === -Infinity)) return table[i]; return table[table.length - 1]; }

  function horiz(body, t, obs, geocentric) {
    let ra, dec;
    if (geocentric) { const v = A.GeoVector(A.Body[body], t, true), r = A.RotateVector(A.Rotation_EQJ_EQD(t), v), eq = A.EquatorFromVector(r); ra = eq.ra; dec = eq.dec; }
    else { const eq = A.Equator(A.Body[body], t, obs, true, true); ra = eq.ra; dec = eq.dec; }
    const h = A.Horizon(t, obs, ra, dec, null); // airless
    return { alt: h.altitude, az: h.azimuth };
  }
  function elong(a, b) { // angle between two alt/az directions
    const c = Math.sin(a.alt * D2R) * Math.sin(b.alt * D2R) + Math.cos(a.alt * D2R) * Math.cos(b.alt * D2R) * Math.cos((a.az - b.az) * D2R);
    return Math.acos(Math.max(-1, Math.min(1, c))) * R2D;
  }

  // Evening of the local civil day containing `day` (any time that day); tzHours for the local date.
  function evaluate(obs, day, opts) {
    opts = opts || {};
    const tz = opts.tzHours === undefined ? 3 : opts.tzHours;
    // Local noon of that day → search sunset and moonset after it.
    const d = new Date(day.getTime() + tz * 3600000), noon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12 - tz));
    const t0 = A.MakeTime(noon);
    const ss = A.SearchRiseSet(A.Body.Sun, obs, -1, t0, 1);
    if (!ss) return { ok: false, reason: "no_sunset" };
    const ms = A.SearchRiseSet(A.Body.Moon, obs, -1, t0.AddDays(-0.2), 1.2);
    // Conjunction (new Moon) before this sunset.
    let nm = A.SearchMoonPhase(0, ss.AddDays(-30), 30), prev = null;
    while (nm && nm.ut <= ss.ut) { prev = nm; nm = A.SearchMoonPhase(0, nm.AddDays(1), 30); }
    const base = { date_local: new Date(noon.getTime() + tz * 3600000).toISOString().slice(0, 10), sunset: ss.date.toISOString(), moonset: ms ? ms.date.toISOString() : null,
      conjunction: prev ? prev.date.toISOString() : null, next_conjunction: nm ? nm.date.toISOString() : null, age_hours: prev ? (ss.ut - prev.ut) * 24 : null };
    if (!prev || base.age_hours > 72) return Object.assign(base, { ok: false, reason: "not_new_moon_period" });
    const lagMin = ms ? (ms.ut - ss.ut) * 1440 : null;
    base.lag_min = lagMin;
    if (lagMin === null || lagMin <= 0) return Object.assign(base, { ok: true, verdict: "sets_before_sun", ar: "القمر يغرب قبل الشمس أو معها: لا يمكن رؤية الهلال", yallop: null, odeh: null });
    const tb = ss.AddDays(4 / 9 * lagMin / 1440);
    const sunT = horiz("Sun", tb, obs, false), moonT = horiz("Moon", tb, obs, false), sunG = horiz("Sun", tb, obs, true), moonG = horiz("Moon", tb, obs, true);
    const arcvTopo = moonT.alt - sunT.alt, arcvGeo = moonG.alt - sunG.alt, arclTopo = elong(sunT, moonT), arclGeo = elong(sunG, moonG);
    const eqM = A.Equator(A.Body.Moon, tb, obs, true, true), sd = Math.asin(R_MOON / (eqM.dist * AU_KM)) * R2D * 60; // topocentric semi-diameter, arcmin
    const W = sd * (1 - Math.cos(arclTopo * D2R)), Wy = sd * (1 - Math.cos(arclGeo * D2R));
    const q = (arcvGeo - (11.8371 - 6.3226 * Wy + 0.7319 * Wy * Wy - 0.1018 * Wy * Wy * Wy)) / 10;
    const V = arcvTopo - (-0.1018 * W * W * W + 0.7319 * W * W - 6.3226 * W + 7.1651);
    const yc = classify(YALLOP, q), oc = classify(ODEH, V);
    return Object.assign(base, {
      ok: true, best_time: tb.date.toISOString(), arcv_topo: arcvTopo, arcv_geo: arcvGeo, arcl_topo: arclTopo, arcl_geo: arclGeo, width_arcmin: W, moon_alt: moonT.alt, sun_alt: sunT.alt, moon_az: moonT.az, sun_az: sunT.az,
      yallop: { q: q, cls: yc.id, ar: yc.ar }, odeh: { V: V, zone: oc.id, ar: oc.ar },
      danjon: arclTopo < 7 ? "الاستطالة أقل من 7° (حد دانجون): لا يتكوّن هلال مرئي" : null,
    });
  }

  // The evenings around the next (or a given) new Moon: day of conjunction and the following two.
  function aroundNewMoon(obs, from, opts) {
    const nm = A.SearchMoonPhase(0, A.MakeTime(from), 32); if (!nm) return null;
    const out = [];
    for (let k = -1; k <= 2; k++) out.push(evaluate(obs, new Date(nm.date.getTime() + k * 86400000), opts));
    return { conjunction: nm.date.toISOString(), evenings: out.filter(function (e) { return e.ok || e.reason === "not_new_moon_period"; }) };
  }

  // Visibility grid over a region (for the map). Returns [{lat, lon, odeh, yallop, verdict}].
  function grid(day, box, step, opts) {
    const out = [];
    for (let la = box.south; la <= box.north + 1e-9; la += step) for (let lo = box.west; lo <= box.east + 1e-9; lo += step) {
      const r = evaluate(new A.Observer(la, lo, 0), day, opts);
      out.push({ lat: la, lon: lo, odeh: r.odeh ? r.odeh.zone : null, V: r.odeh ? r.odeh.V : null, yallop: r.yallop ? r.yallop.cls : null, verdict: r.verdict || null });
    }
    return out;
  }

  return { evaluate, aroundNewMoon, grid, YALLOP, ODEH };
});
