// Sky guide engine: local, offline calculations on top of Astronomy Engine (vendor/astronomy-engine).
// - Star positions: J2000 catalogue → horizon via Astronomy.Rotation_EQJ_HOR (precession + nutation
//   + Earth rotation) and standard refraction. Proper motion and annual aberration are ignored
//   (< 1′ for naked-eye stars over decades; far below what a phone can show).
// - Planets, Moon, Sun: Astronomy.Equator/Horizon (topocentric, of-date, refraction "normal").
// - Rise/set/transit of a star: Astronomy.DefineStar + SearchRiseSet / SearchHourAngle.
// - Visibility: a transparent, labelled approximation — never "visible" just for being above the horizon.
// Everything is computed; nothing here is an observation.
(function (root, factory) {
  const A = (root && root.Astronomy) || (typeof require === "function" ? require("../../../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js") : null);
  const api = factory(A);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SkyEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Astronomy) {
  "use strict";
  if (!Astronomy) throw new Error("Astronomy Engine is required");
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // ---------- catalogue ----------
  // Turns the compact stars.json into objects with a unit vector (J2000).
  function loadCatalog(doc) {
    if (!doc || !Array.isArray(doc.columns) || !Array.isArray(doc.stars)) throw new TypeError("bad star catalogue");
    const c = {}; doc.columns.forEach(function (k, i) { c[k] = i; });
    return doc.stars.map(function (s, idx) {
      const ra = s[c.ra] * D2R, dec = s[c.dec] * D2R;
      return {
        idx: idx, hip: s[c.hip], name_en: s[c.name_en], name_ar: s[c.name_ar], ra: s[c.ra], dec: s[c.dec], mag: s[c.mag],
        absmag: s[c.absmag], dist_ly: s[c.dist_ly], spect: s[c.spect], ci: s[c.ci], bayer: s[c.bayer], flam: s[c.flam],
        con: s[c.con], multiple: s[c.multiple], variable: s[c.var],
        v: [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)],
      };
    });
  }

  function observer(lat, lon, elevM) { return new Astronomy.Observer(lat, lon, elevM || 0); }

  // J2000 equatorial → horizontal rotation for one instant (reuse it for all stars of a frame).
  function frame(date, obs) {
    const time = Astronomy.MakeTime(date);
    return { time: time, obs: obs, rot: Astronomy.Rotation_EQJ_HOR(time, obs).rot };
  }

  // Astronomy Engine's HOR frame: x = north, y = west, z = zenith. Azimuth is measured from north toward east.
  function horizontalFromVector(fr, v) {
    const r = fr.rot;
    const x = r[0][0] * v[0] + r[1][0] * v[1] + r[2][0] * v[2];
    const y = r[0][1] * v[0] + r[1][1] * v[1] + r[2][1] * v[2];
    const z = r[0][2] * v[0] + r[1][2] * v[1] + r[2][2] * v[2];
    const geo = Math.asin(Math.max(-1, Math.min(1, z))) * R2D;
    let az = Math.atan2(-y, x) * R2D; if (az < 0) az += 360;
    return { alt: geo + Astronomy.Refraction("normal", geo), alt_geometric: geo, az: az };
  }

  function starHorizontal(fr, star) { return horizontalFromVector(fr, star.v); }

  function raDecVector(raDeg, decDeg) {
    const ra = raDeg * D2R, dec = decDeg * D2R;
    return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  }

  // ---------- solar system ----------
  const PLANETS = [
    { id: "Mercury", ar: "عطارد" }, { id: "Venus", ar: "الزهرة" }, { id: "Mars", ar: "المريخ" },
    { id: "Jupiter", ar: "المشتري" }, { id: "Saturn", ar: "زحل" }, { id: "Uranus", ar: "أورانوس" }, { id: "Neptune", ar: "نبتون" },
  ];

  function bodyHorizontal(body, fr) {
    const eq = Astronomy.Equator(body, fr.time, fr.obs, true, true);
    const hor = Astronomy.Horizon(fr.time, fr.obs, eq.ra, eq.dec, "normal");
    return { alt: hor.altitude, az: hor.azimuth, ra_hours: eq.ra, dec: eq.dec, dist_au: eq.dist };
  }

  function planets(fr) {
    return PLANETS.map(function (p) {
      const h = bodyHorizontal(Astronomy.Body[p.id], fr);
      let mag = null; try { mag = Astronomy.Illumination(Astronomy.Body[p.id], fr.time).mag; } catch (e) { mag = null; }
      const con = Astronomy.Constellation(h.ra_hours, h.dec);
      return { id: p.id, name_ar: p.ar, kind: "planet", alt: h.alt, az: h.az, mag: mag, ra: h.ra_hours * 15, dec: h.dec, dist_au: h.dist_au, con: con ? con.symbol : null };
    });
  }

  function sun(fr) { return bodyHorizontal(Astronomy.Body.Sun, fr); }

  function moon(fr) {
    const h = bodyHorizontal(Astronomy.Body.Moon, fr);
    const ill = Astronomy.Illumination(Astronomy.Body.Moon, fr.time);
    const phaseAngle = Astronomy.MoonPhase(fr.time); // 0 new, 90 first quarter, 180 full, 270 last quarter
    return { alt: h.alt, az: h.az, ra: h.ra_hours * 15, dec: h.dec, mag: ill.mag, illumination: ill.phase_fraction, phase_deg: phaseAngle, phase_ar: moonPhaseName(phaseAngle) };
  }

  function moonPhaseName(deg) {
    const names = ["محاق", "هلال متزايد", "تربيع أول", "أحدب متزايد", "بدر", "أحدب متناقص", "تربيع ثانٍ", "هلال متناقص"];
    return names[Math.floor(((deg + 22.5) % 360) / 45)];
  }

  // Next lunar phases (new, first quarter, full, last quarter) after `date`.
  function nextMoonPhases(date, count) {
    const out = []; let t = Astronomy.MakeTime(date);
    const label = { 0: "محاق", 90: "تربيع أول", 180: "بدر", 270: "تربيع ثانٍ" };
    for (let i = 0; i < (count || 4); i++) {
      let best = null;
      [0, 90, 180, 270].forEach(function (ph) {
        const r = Astronomy.SearchMoonPhase(ph, t, 40);
        if (r && (!best || r.ut < best.time.ut)) best = { time: r, phase: ph };
      });
      if (!best) break;
      out.push({ phase: best.phase, label: label[best.phase], date: best.time.date.toISOString() });
      t = best.time.AddDays(0.5);
    }
    return out;
  }

  // ---------- sky conditions & visibility ----------
  // Bortle scale (Bortle 2001, Sky & Telescope) — naked-eye limiting magnitude range midpoints.
  const BORTLE = {
    1: { nelm: 7.8, ar: "سماء مظلمة ممتازة (صحراء بعيدة)" }, 2: { nelm: 7.3, ar: "سماء مظلمة نموذجية" },
    3: { nelm: 6.8, ar: "سماء ريفية" }, 4: { nelm: 6.3, ar: "انتقال ريفي/ضواحي" }, 5: { nelm: 5.8, ar: "ضواحي المدن" },
    6: { nelm: 5.3, ar: "ضواحي مضيئة" }, 7: { nelm: 4.8, ar: "انتقال ضواحي/مدينة" }, 8: { nelm: 4.3, ar: "سماء مدينة" },
    9: { nelm: 4.0, ar: "وسط مدينة كبيرة" },
  };
  const EXTINCTION_K = 0.25; // mag per airmass; typical for a clear but not pristine sky (dust raises it).

  function airmass(altDeg) {
    if (altDeg <= 0) return Infinity;
    // Kasten & Young (1989).
    return 1 / (Math.sin(altDeg * D2R) + 0.50572 * Math.pow(altDeg + 6.07995, -1.6364));
  }

  // Effective naked-eye limit for this moment. Inputs: bortle (1–9), sun altitude, moon {alt, illumination}, cloud % (optional).
  function skyConditions(opts) {
    const b = BORTLE[opts.bortle] || BORTLE[5];
    let limit = b.nelm, phase = "night", notes = [];
    const s = opts.sunAlt;
    if (s > -0.833) { phase = "day"; limit = -4; notes.push("النهار: لا تُرى النجوم بالعين عادة"); }
    else if (s > -6) { phase = "civil"; limit = Math.min(limit, 1.0); notes.push("شفق مدني: ألمع النجوم والكواكب فقط"); }
    else if (s > -12) { phase = "nautical"; limit = Math.min(limit, 3.5); notes.push("شفق بحري: السماء لم تظلم تماماً"); }
    else if (s > -18) { phase = "astronomical"; limit = limit - 0.5; notes.push("شفق فلكي: قريب من الظلام التام"); }
    if (opts.moon && opts.moon.alt > 0 && opts.moon.illumination > 0.25 && phase !== "day") {
      const cut = Math.round(opts.moon.illumination * 1.5 * 10) / 10;
      limit -= cut; notes.push("ضوء القمر يخفض حد الرؤية بنحو " + cut + " قدر");
    }
    let cloud = null;
    if (opts.cloud !== null && opts.cloud !== undefined && isFinite(opts.cloud)) {
      cloud = opts.cloud;
      if (cloud >= 80) notes.push("غيوم كثيفة (" + Math.round(cloud) + "٪): الرؤية محجوبة غالباً");
      else if (cloud >= 40) notes.push("غيوم جزئية (" + Math.round(cloud) + "٪): قد تحجب أجزاء من السماء");
    }
    return { phase: phase, limit_mag: Math.round(limit * 100) / 100, bortle: opts.bortle, bortle_ar: b.ar, nelm_dark: b.nelm, cloud: cloud, notes: notes };
  }

  // Classifies one object at altitude `alt` with catalogue magnitude `mag`.
  //  below_horizon | too_low | visible (comfortably) | marginal | needs_dark_sky | not_naked_eye | clouded
  function visibility(mag, alt, cond) {
    if (alt <= 0) return { id: "below_horizon", ar: "تحت الأفق", mag_eff: null };
    if (mag === null || mag === undefined) return { id: "unknown", ar: "القدر غير معروف", mag_eff: null };
    const eff = mag + EXTINCTION_K * (airmass(alt) - 1);
    if (alt < 5) return { id: "too_low", ar: "منخفض جداً قرب الأفق (يحجبه الغبار والعوائق غالباً)", mag_eff: eff };
    if (cond.cloud !== null && cond.cloud >= 80) return { id: "clouded", ar: "فوق الأفق لكن الغيوم تحجبه غالباً", mag_eff: eff };
    if (eff <= cond.limit_mag - 1) return { id: "visible", ar: "يُرى غالباً بالعين المجردة الآن", mag_eff: eff };
    if (eff <= cond.limit_mag) return { id: "marginal", ar: "على حد الرؤية: يحتاج تكيّف العين مع الظلام", mag_eff: eff };
    if (eff <= 6.5 && cond.phase !== "day") return { id: "needs_dark_sky", ar: "يحتاج سماء أظلم أو ظروفاً أفضل", mag_eff: eff };
    return { id: "not_naked_eye", ar: "أخفت من حد العين المجردة الآن", mag_eff: eff };
  }

  // ---------- star facts (from the catalogue, plus clearly labelled derivations) ----------
  const GREEK = { Alp: "α", Bet: "β", Gam: "γ", Del: "δ", Eps: "ε", Zet: "ζ", Eta: "η", The: "θ", Iot: "ι", Kap: "κ", Lam: "λ", Mu: "μ", Nu: "ν", Xi: "ξ", Omi: "ο", Pi: "π", Rho: "ρ", Sig: "σ", Tau: "τ", Ups: "υ", Phi: "φ", Chi: "χ", Psi: "ψ", Ome: "ω" };

  function bayerKey(b) { const m = b ? /^([A-Z][a-z]{1,2})(-?\d*)$/.exec(b) : null; return m ? { letter: m[1], n: m[2] ? m[2].replace("-", "") : "" } : null; }

  function scientificName(s) {
    const k = bayerKey(s.bayer);
    if (k && GREEK[k.letter]) return GREEK[k.letter] + (k.n ? k.n : "") + " " + s.con;
    if (s.flam) return s.flam + " " + s.con;
    return s.hip ? "HIP " + s.hip : null;
  }

  // Arabic display name: traditional name if curated, else a systematic designation (never invented).
  function arabicName(s, names) {
    if (s.name_ar) return { text: s.name_ar, kind: "traditional" };
    const k = bayerKey(s.bayer), con = names && names.constellations ? names.constellations[s.con] : null;
    if (k && names && names.bayer && names.bayer[k.letter] && con) return { text: names.bayer[k.letter] + (k.n ? " " + k.n : "") + " " + con, kind: "designation" };
    if (s.flam && con) return { text: s.flam + " " + con, kind: "designation" };
    if (s.name_en) return { text: s.name_en, kind: "international" };
    return { text: s.hip ? "HIP " + s.hip : "نجم بلا اسم في الفهرس", kind: "catalogue" };
  }

  // Spectral class letter; null for composite spectra ("comp" in HYG), where one letter would mislead.
  function spectralClass(spect) { if (!spect || /comp/i.test(spect)) return null; const m = /^[OBAFGKM]/.exec(spect.trim()); return m ? m[0] : null; }
  // Colour from B−V when the spectrum is composite or missing (standard B−V ranges by spectral class).
  function colorClassFromBV(ci) {
    if (ci === null || ci === undefined || !isFinite(ci)) return null;
    return ci < -0.25 ? "O" : ci < -0.02 ? "B" : ci < 0.3 ? "A" : ci < 0.58 ? "F" : ci < 0.81 ? "G" : ci < 1.4 ? "K" : "M";
  }
  function colorInfo(s) {
    const c = spectralClass(s.spect); if (c) return { cls: c, ar: COLOR_AR[c], from: "spectrum" };
    const b = colorClassFromBV(s.ci); return b ? { cls: b, ar: COLOR_AR[b], from: "bv" } : null;
  }
  const COLOR_AR = { O: "أزرق", B: "أزرق مبيضّ", A: "أبيض", F: "أبيض مصفرّ", G: "أصفر", K: "برتقالي", M: "أحمر برتقالي" };

  // Ballesteros (2012, EPL 97:34008) black-body estimate from B−V. Only an estimate; null outside −0.4…2.0.
  function temperatureFromBV(ci) {
    if (ci === null || ci === undefined || !isFinite(ci) || ci < -0.4 || ci > 2.0) return null;
    return Math.round(4600 * (1 / (0.92 * ci + 1.7) + 1 / (0.92 * ci + 0.62)) / 10) * 10;
  }

  function brightnessAr(mag) {
    if (mag === null || mag === undefined) return null;
    if (mag < 0) return "لامع جداً"; if (mag < 1.5) return "لامع"; if (mag < 3) return "متوسط السطوع";
    if (mag < 4.5) return "خافت"; return "خافت جداً (يحتاج سماء مظلمة)";
  }

  function hms(deg) { const h = ((deg / 15) % 24 + 24) % 24, H = Math.floor(h), m = (h - H) * 60, M = Math.floor(m), S = Math.round((m - M) * 60); return H + "س " + M + "د " + (S === 60 ? 59 : S) + "ث"; }
  function dms(deg) { const s = deg < 0 ? "−" : "+", a = Math.abs(deg), D = Math.floor(a), m = (a - D) * 60, M = Math.floor(m), S = Math.round((m - M) * 60); return s + D + "° " + M + "′ " + (S === 60 ? 59 : S) + "″"; }

  // Field completeness: which catalogue fields are present for this star.
  const FACT_FIELDS = ["dist_ly", "absmag", "spect", "ci", "bayer", "con"];
  function completeness(s) { const have = FACT_FIELDS.filter(function (k) { return s[k] !== null && s[k] !== undefined && s[k] !== ""; }).length; return { have: have, of: FACT_FIELDS.length }; }

  // ---------- rise / set / transit ----------
  // Uses Star1 slot; rise/set include standard refraction. Returns ISO strings or flags.
  function starRiseSet(star, obs, date) {
    Astronomy.DefineStar(Astronomy.Body.Star1, star.ra / 15, star.dec, star.dist_ly || 1000);
    const t = Astronomy.MakeTime(date);
    // Circumpolar / never rises (geometric: the pole is at altitude = |latitude|).
    const lat = obs.latitude;
    const circumpolar = lat >= 0 ? star.dec > 90 - lat : star.dec < -90 - lat;
    const neverRises = lat >= 0 ? star.dec < -(90 - lat) : star.dec > 90 + lat;
    if (circumpolar) {
      const tr = Astronomy.SearchHourAngle(Astronomy.Body.Star1, obs, 0, t, +1);
      return { circumpolar: true, never_rises: false, rise: null, set: null, transit: tr.time.date.toISOString(), transit_alt: tr.hor.altitude };
    }
    if (neverRises) return { circumpolar: false, never_rises: true, rise: null, set: null, transit: null, transit_alt: null };
    const rise = Astronomy.SearchRiseSet(Astronomy.Body.Star1, obs, +1, t, 1.1);
    const set = Astronomy.SearchRiseSet(Astronomy.Body.Star1, obs, -1, t, 1.1);
    const tr = Astronomy.SearchHourAngle(Astronomy.Body.Star1, obs, 0, t, +1);
    return { circumpolar: false, never_rises: false, rise: rise ? rise.date.toISOString() : null, set: set ? set.date.toISOString() : null, transit: tr.time.date.toISOString(), transit_alt: tr.hor.altitude };
  }

  // Sun events for the coming night: sunset, astronomical dusk/dawn, sunrise.
  function nightWindow(obs, date) {
    const t = Astronomy.MakeTime(date), B = Astronomy.Body.Sun;
    const iso = function (x) { return x ? x.date.toISOString() : null; };
    const sunset = Astronomy.SearchRiseSet(B, obs, -1, t, 1);
    const from = sunset || t;
    return {
      sunset: iso(sunset),
      dusk_astronomical: iso(Astronomy.SearchAltitude(B, obs, -1, from, 1, -18)),
      dawn_astronomical: iso(Astronomy.SearchAltitude(B, obs, +1, from, 1, -18)),
      sunrise: iso(Astronomy.SearchRiseSet(B, obs, +1, from, 1)),
    };
  }

  // Altitude/azimuth samples over [from, to] for the star path view.
  function path(star, obs, from, to, stepMin) {
    const out = [], step = (stepMin || 20) * 60000;
    for (let t = from.getTime(); t <= to.getTime(); t += step) {
      const fr = frame(new Date(t), obs), h = starHorizontal(fr, star);
      out.push({ time: new Date(t).toISOString(), alt: h.alt, az: h.az });
    }
    return out;
  }

  // ---------- meteor showers ----------
  // IMO Meteor Shower Calendar 2026, Table 5 (Working List of Visual Meteor Showers), J. Rendtel (ed.).
  // Peak dates are computed each year from the solar longitude of maximum (λ☉, J2000).
  const METEOR_SHOWERS = [
    { code: "QUA", ar: "الرُبعيات", en: "Quadrantids", active: "Dec 28–Jan 12", sollong: 283.15, ra: 230, dec: 49, v: 41, zhr: 80 },
    { code: "LYR", ar: "القيثاريات (أبريل)", en: "April Lyrids", active: "Apr 14–Apr 30", sollong: 32.32, ra: 271, dec: 34, v: 49, zhr: 18 },
    { code: "ETA", ar: "إيتا الدلويات", en: "η-Aquariids", active: "Apr 19–May 28", sollong: 45.5, ra: 338, dec: -1, v: 66, zhr: 50 },
    { code: "SDA", ar: "دلتا الدلويات الجنوبية", en: "S. δ-Aquariids", active: "Jul 12–Aug 23", sollong: 128, ra: 340, dec: -16, v: 41, zhr: 25 },
    { code: "CAP", ar: "ألفا الجدييات", en: "α-Capricornids", active: "Jul 03–Aug 15", sollong: 128, ra: 307, dec: -10, v: 23, zhr: 5 },
    { code: "PER", ar: "البرشاويات", en: "Perseids", active: "Jul 17–Aug 24", sollong: 140.0, ra: 48, dec: 58, v: 59, zhr: 100 },
    { code: "DRA", ar: "التنينيات", en: "Draconids", active: "Oct 06–Oct 10", sollong: 195.4, ra: 262, dec: 54, v: 20, zhr: 5 },
    { code: "ORI", ar: "الجباريات", en: "Orionids", active: "Oct 02–Nov 07", sollong: 208, ra: 95, dec: 16, v: 66, zhr: 20 },
    { code: "STA", ar: "الثوريات الجنوبية", en: "Southern Taurids", active: "Sep 20–Nov 20", sollong: 223, ra: 52, dec: 15, v: 27, zhr: 7 },
    { code: "NTA", ar: "الثوريات الشمالية", en: "Northern Taurids", active: "Oct 20–Dec 10", sollong: 230, ra: 58, dec: 22, v: 29, zhr: 5 },
    { code: "LEO", ar: "الأسديات", en: "Leonids", active: "Nov 06–Nov 30", sollong: 235.27, ra: 152, dec: 22, v: 71, zhr: 15 },
    { code: "GEM", ar: "التوأميات", en: "Geminids", active: "Dec 04–Dec 20", sollong: 262.2, ra: 112, dec: 33, v: 35, zhr: 150 },
    { code: "URS", ar: "الدبيات", en: "Ursids", active: "Dec 17–Dec 26", sollong: 270.7, ra: 217, dec: 76, v: 33, zhr: 10 },
  ];
  const METEOR_SOURCE = "IMO Meteor Shower Calendar 2026 — Working List (Table 5)";

  // Next peaks after `date`, sorted. Moon illumination at peak is computed for context.
  function meteorPeaks(date) {
    const t0 = Astronomy.MakeTime(new Date(date.getTime() - 2 * 86400000));
    return METEOR_SHOWERS.map(function (m) {
      const peak = Astronomy.SearchSunLongitude(m.sollong, t0, 370);
      const ill = peak ? Astronomy.Illumination(Astronomy.Body.Moon, peak).phase_fraction : null;
      return Object.assign({}, m, { peak: peak ? peak.date.toISOString() : null, moon_illumination: ill });
    }).filter(function (m) { return m.peak; }).sort(function (a, b) { return a.peak < b.peak ? -1 : 1; });
  }

  // ---------- search ----------
  function normalizeAr(s) {
    return String(s || "").toLowerCase()
      .replace(/[ً-ٰٟـ]/g, "") // tashkeel + tatweel
      .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
      .replace(/(^|\s)ال/g, "$1").replace(/[()\-·,]/g, " ").replace(/\s+/g, " ").trim();
  }

  // Search keys: displayed Arabic name, English name, scientific designation, HIP, curated aliases
  // (e.g. «النجم القطبي», «بنات نعش») and — at lower priority — the constellation's Arabic name, so
  // «الدب الأصغر» lists that constellation's stars by brightness (Polaris first).
  function searchIndex(stars, names) {
    const aliases = (names && names.aliases) || {}, cons = (names && names.constellations) || {};
    return stars.map(function (s) {
      const ar = arabicName(s, names).text;
      const keys = [normalizeAr(ar), normalizeAr(s.name_en), normalizeAr(scientificName(s)), s.hip ? "hip " + s.hip : ""]
        .concat((aliases[String(s.hip)] || []).map(normalizeAr)).filter(Boolean);
      return { star: s, keys: keys, con: cons[s.con] ? normalizeAr(cons[s.con]) : "" };
    });
  }

  function search(index, q, limit) {
    const n = normalizeAr(q); if (!n) return [];
    const out = [];
    index.forEach(function (e) {
      let score = 0;
      e.keys.forEach(function (k) { if (k === n) score = Math.max(score, 3); else if (k.indexOf(n) === 0) score = Math.max(score, 2); else if (k.indexOf(n) > 0) score = Math.max(score, 1); });
      if (e.con && (e.con === n || (n.length >= 3 && e.con.indexOf(n) === 0))) score = Math.max(score, 2.5);
      if (score) out.push({ star: e.star, score: score });
    });
    out.sort(function (a, b) { return b.score - a.score || a.star.mag - b.star.mag; });
    return out.slice(0, limit || 10).map(function (x) { return x.star; });
  }

  // ---------- projections ----------
  // Stereographic projection of (alt, az) about a centre (alt0, az0), seen from inside the celestial sphere
  // (as the observer sees it: facing north, east is on the right). Returns unit-plane x (right), y (up),
  // or null for points more than ~170° away. Centred on the zenith with az0 = 180 it is the usual
  // planisphere: north at the top, south at the bottom, east on the left.
  function stereo(alt, az, alt0, az0) {
    const a = alt * D2R, z = az * D2R, a0 = alt0 * D2R, z0 = az0 * D2R;
    const cosc = Math.sin(a0) * Math.sin(a) + Math.cos(a0) * Math.cos(a) * Math.cos(z - z0);
    if (cosc < -0.985) return null;
    const k = 2 / (1 + cosc);
    return { x: k * Math.cos(a) * Math.sin(z - z0), y: k * (Math.cos(a0) * Math.sin(a) - Math.sin(a0) * Math.cos(a) * Math.cos(z - z0)) };
  }

  // Gnomonic (pinhole camera) projection, for the camera view. null behind the camera.
  function gnomonic(alt, az, alt0, az0) {
    const a = alt * D2R, z = az * D2R, a0 = alt0 * D2R, z0 = az0 * D2R;
    const cosc = Math.sin(a0) * Math.sin(a) + Math.cos(a0) * Math.cos(a) * Math.cos(z - z0);
    if (cosc <= 0.05) return null;
    return { x: Math.cos(a) * Math.sin(z - z0) / cosc, y: (Math.cos(a0) * Math.sin(a) - Math.sin(a0) * Math.cos(a) * Math.cos(z - z0)) / cosc };
  }

  // Inverse gnomonic: plane point (x right, y up) about centre (alt0, az0) → {alt, az}.
  function gnomonicInverse(x, y, alt0, az0) {
    const rho = Math.hypot(x, y); if (rho < 1e-12) return { alt: alt0, az: az0 };
    const c = Math.atan(rho), a0 = alt0 * D2R, sc = Math.sin(c), cc = Math.cos(c);
    const alt = Math.asin(cc * Math.sin(a0) + y * sc * Math.cos(a0) / rho) * R2D;
    let az = az0 + Math.atan2(x * sc, rho * Math.cos(a0) * cc - y * Math.sin(a0) * sc) * R2D;
    az = ((az % 360) + 360) % 360;
    return { alt: alt, az: az };
  }

  // Angular separation (deg) between two alt/az points.
  function separation(alt1, az1, alt2, az2) {
    const c = Math.sin(alt1 * D2R) * Math.sin(alt2 * D2R) + Math.cos(alt1 * D2R) * Math.cos(alt2 * D2R) * Math.cos((az1 - az2) * D2R);
    return Math.acos(Math.max(-1, Math.min(1, c))) * R2D;
  }

  const COMPASS_AR = ["الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي"];
  function compassAr(az) { return COMPASS_AR[Math.round(((az % 360) + 360) % 360 / 45) % 8]; }

  // Plain-language pointing guide from the current view direction to a target.
  function guide(fromAlt, fromAz, toAlt, toAz) {
    let dAz = ((toAz - fromAz + 540) % 360) - 180; const dAlt = toAlt - fromAlt;
    const parts = [];
    if (Math.abs(dAz) >= 3) parts.push((dAz > 0 ? "استدر يميناً " : "استدر يساراً ") + Math.round(Math.abs(dAz)) + "°");
    if (Math.abs(dAlt) >= 3) parts.push((dAlt > 0 ? "ارفع الهاتف " : "اخفض الهاتف ") + Math.round(Math.abs(dAlt)) + "°");
    return { d_az: dAz, d_alt: dAlt, on_target: parts.length === 0, text: parts.length ? parts.join(" ثم ") : "النجم أمامك الآن" };
  }

  return {
    Astronomy: Astronomy, PLANETS, BORTLE, EXTINCTION_K, METEOR_SHOWERS, METEOR_SOURCE, COLOR_AR,
    loadCatalog, observer, frame, horizontalFromVector, starHorizontal, raDecVector, planets, sun, moon, moonPhaseName, nextMoonPhases,
    airmass, skyConditions, visibility, scientificName, arabicName, spectralClass, colorClassFromBV, colorInfo, temperatureFromBV, brightnessAr, hms, dms, completeness,
    starRiseSet, nightWindow, path, meteorPeaks, normalizeAr, searchIndex, search, stereo, gnomonic, gnomonicInverse, separation, compassAr, guide,
  };
});
