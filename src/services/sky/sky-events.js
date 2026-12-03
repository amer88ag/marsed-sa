// Astronomical events in a time window, computed locally with Astronomy Engine:
// Moon–planet and planet–planet conjunctions (closest approach on the sky), Moon phases,
// lunar perigee/apogee and "supermoons", planetary oppositions and greatest elongations,
// equinoxes and solstices, eclipses (with local visibility) and meteor-shower peaks.
// Used by «الليلة» (the next days) and the yearly calendar.
(function (root, factory) {
  const A = (root && root.Astronomy) || (typeof require === "function" ? require("../../../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js") : null);
  const E = (root && root.SkyEngine) || (typeof require === "function" ? require("./sky-engine.js") : null);
  const api = factory(A, E);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SkyEvents = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (A, E) {
  "use strict";
  const PL = { Mercury: "عطارد", Venus: "الزهرة", Mars: "المريخ", Jupiter: "المشتري", Saturn: "زحل", Uranus: "أورانوس", Neptune: "نبتون" };
  const BRIGHT = ["Mercury", "Venus", "Mars", "Jupiter", "Saturn"];
  const DAY = 86400000;
  const iso = function (t) { return t.date ? t.date.toISOString() : t.toISOString(); };

  function geoVec(body, t) { const v = A.GeoVector(A.Body[body], t, true); return [v.x, v.y, v.z]; }
  function sepDeg(a, b) { const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2])); return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI; }

  // Closest approaches below `limit` degrees between two bodies (geocentric), scanning with `stepH`.
  function closeApproaches(b1, b2, from, to, limit, stepH) {
    const out = [], step = (stepH || 2) * 3600000;
    const sep = function (ms) { const t = A.MakeTime(new Date(ms)); return sepDeg(geoVec(b1, t), geoVec(b2, t)); };
    let p2 = sep(from.getTime() - step), p1 = sep(from.getTime());
    for (let ms = from.getTime() + step; ms <= to.getTime() + step; ms += step) {
      const s = sep(ms);
      if (p1 < p2 && p1 <= s && p1 < limit + 1) {
        // golden-section refine around ms - step
        let a = ms - 2 * step, b = ms;
        for (let i = 0; i < 40 && b - a > 60000; i++) { const m1 = b - (b - a) / 1.618, m2 = a + (b - a) / 1.618; if (sep(m1) < sep(m2)) b = m2; else a = m1; }
        const tm = (a + b) / 2, sm = sep(tm);
        if (sm < limit && tm >= from.getTime() && tm <= to.getTime()) out.push({ time: new Date(tm).toISOString(), separation: sm });
      }
      p2 = p1; p1 = s;
    }
    return out;
  }

  // Altitudes at a moment, to say whether an event can be seen from the site.
  function altAt(body, date, obs) {
    const t = A.MakeTime(date), eq = A.Equator(A.Body[body], t, obs, true, true);
    return A.Horizon(t, obs, eq.ra, eq.dec, "normal").altitude;
  }
  // Best dark moment near `date` (±12 h) when both bodies are above 10° and the Sun below −6°.
  function bestView(bodies, date, obs) {
    let best = null;
    for (let h = -12; h <= 12; h += 0.5) {
      const d = new Date(date.getTime() + h * 3600000);
      if (altAt("Sun", d, obs) > -6) continue;
      const m = Math.min.apply(null, bodies.map(function (b) { return altAt(b, d, obs); }));
      if (m > 10 && (!best || m > best.alt)) best = { time: d.toISOString(), alt: m, dir: E.compassAr(azAt(bodies[0], d, obs)) };
    }
    return best;
  }
  // Angular distance from the Sun (geocentric); events closer than ~15° are lost in twilight.
  function solarElongation(body, date) { const t = A.MakeTime(date); return sepDeg(geoVec(body, t), geoVec("Sun", t)); }
  function azAt(body, date, obs) { const t = A.MakeTime(date), eq = A.Equator(A.Body[body], t, obs, true, true); return A.Horizon(t, obs, eq.ra, eq.dec, "normal").azimuth; }

  function events(obs, from, to, opts) {
    opts = opts || {};
    const out = [], t0 = A.MakeTime(from), days = (to - from) / DAY;
    const push = function (e) { if (Date.parse(e.time) >= from.getTime() && Date.parse(e.time) <= to.getTime()) out.push(e); };

    // Moon phases.
    const PH = { 0: "محاق", 90: "تربيع أول", 180: "بدر", 270: "تربيع ثانٍ" };
    let q = A.SearchMoonQuarter(t0);
    while (q && q.time.ut < A.MakeTime(to).ut) { push({ time: iso(q.time), kind: "moon_phase", title_ar: PH[q.quarter * 90], phase: q.quarter * 90 }); q = A.NextMoonQuarter(q); }

    // Perigee / apogee and supermoons (full Moon within 2 days of a perigee closer than 360,000 km).
    let ap = A.SearchLunarApsis(t0);
    const perigees = [];
    while (ap && ap.time.ut < A.MakeTime(to).ut + 2) {
      const per = ap.kind === 0;
      if (per) perigees.push(ap);
      push({ time: iso(ap.time), kind: per ? "perigee" : "apogee", title_ar: per ? "القمر في الحضيض (أقرب نقطة)" : "القمر في الأوج (أبعد نقطة)", detail_ar: Math.round(ap.dist_km).toLocaleString("en") + " كم" });
      ap = A.NextLunarApsis(ap);
    }
    out.filter(function (e) { return e.kind === "moon_phase" && e.phase === 180; }).forEach(function (fm) {
      const near = perigees.filter(function (p) { return Math.abs(Date.parse(iso(p.time)) - Date.parse(fm.time)) < 2 * DAY && p.dist_km < 360000; })[0];
      if (near) { fm.title_ar = "بدر عملاق (قمر عملاق)"; fm.detail_ar = "البدر قرب الحضيض: أكبر وأسطع قليلاً من المعتاد"; fm.supermoon = true; }
    });

    // Conjunctions.
    if (days <= 400) {
      BRIGHT.forEach(function (p) {
        closeApproaches("Moon", p, from, to, opts.moonLimit || 4, 2).forEach(function (c) {
          const bv = bestView(["Moon", p], new Date(c.time), obs);
          const el = solarElongation(p, new Date(c.time));
          out.push({ time: c.time, kind: "conjunction", bodies: ["Moon", p], separation: c.separation, sun_elongation: el, title_ar: "اقتران القمر و" + PL[p], detail_ar: "يفصلهما " + c.separation.toFixed(1) + "° في السماء" + (el < 15 ? " — قريبان من الشمس، لا يُريان غالباً" : ""), best_view: el < 15 ? null : bv });
        });
      });
      for (let i = 0; i < BRIGHT.length; i++) for (let j = i + 1; j < BRIGHT.length; j++) {
        closeApproaches(BRIGHT[i], BRIGHT[j], from, to, opts.planetLimit || 2, 6).forEach(function (c) {
          const bv = bestView([BRIGHT[i], BRIGHT[j]], new Date(c.time), obs);
          const el = solarElongation(BRIGHT[i], new Date(c.time));
          out.push({ time: c.time, kind: "conjunction", bodies: [BRIGHT[i], BRIGHT[j]], separation: c.separation, sun_elongation: el, title_ar: "اقتران " + PL[BRIGHT[i]] + " و" + PL[BRIGHT[j]], detail_ar: "يفصلهما " + c.separation.toFixed(1) + "°" + (el < 15 ? " — قريبان من الشمس، لا يُريان غالباً" : ""), best_view: el < 15 ? null : bv });
        });
      }
    }

    // Oppositions of the outer planets and greatest elongations of Mercury and Venus.
    ["Mars", "Jupiter", "Saturn", "Uranus", "Neptune"].forEach(function (p) {
      // Astronomy Engine: relative heliocentric longitude 0° = opposition for an outer planet (180° = conjunction with the Sun).
      let r = A.SearchRelativeLongitude(A.Body[p], 0, t0), n = 0;
      while (r && r.ut < A.MakeTime(to).ut && n++ < 5) {
        push({ time: iso(r), kind: "opposition", title_ar: PL[p] + " في التقابل", detail_ar: "يشرق مع الغروب ويبقى طوال الليل، في أقرب وأسطع حالاته تقريباً" });
        r = A.SearchRelativeLongitude(A.Body[p], 0, r.AddDays(30));
      }
    });
    ["Mercury", "Venus"].forEach(function (p) {
      let e = A.SearchMaxElongation(A.Body[p], t0), n = 0;
      while (e && e.time.ut < A.MakeTime(to).ut && n++ < 8) {
        push({ time: iso(e.time), kind: "elongation", title_ar: "أقصى استطالة " + (e.visibility === "morning" ? "صباحية" : "مسائية") + " لـ" + PL[p], detail_ar: "يبعد " + e.elongation.toFixed(1) + "° عن الشمس؛ أفضل وقت لرؤيته " + (e.visibility === "morning" ? "قبل الشروق شرقاً" : "بعد الغروب غرباً") });
        e = A.SearchMaxElongation(A.Body[p], e.time.AddDays(1));
      }
    });

    // Equinoxes and solstices.
    for (let y = from.getUTCFullYear(); y <= to.getUTCFullYear(); y++) {
      const s = A.Seasons(y);
      [[s.mar_equinox, "الاعتدال الربيعي"], [s.jun_solstice, "الانقلاب الصيفي (أطول نهار)"], [s.sep_equinox, "الاعتدال الخريفي"], [s.dec_solstice, "الانقلاب الشتوي (أقصر نهار)"]]
        .forEach(function (x) { push({ time: iso(x[0]), kind: "season", title_ar: x[1] }); });
    }

    // Eclipses (lunar with local phase visibility; solar as seen from the site).
    let le = A.SearchLunarEclipse(t0);
    while (le && le.peak.ut < A.MakeTime(to).ut) {
      const up = function (m) { return altAt("Moon", new Date(le.peak.date.getTime() + m * 60000), obs) > 0; };
      const seen = [0, -le.sd_partial, le.sd_partial, -le.sd_total, le.sd_total].some(function (m) { return m === 0 || m ? up(m) : false; });
      const kind = { penumbral: "شبه ظلي", partial: "جزئي", total: "كلي" }[le.kind];
      push({ time: iso(le.peak), kind: "lunar_eclipse", title_ar: "خسوف قمر " + kind, detail_ar: seen ? "يُرى من موقعك (كلياً أو جزئياً)" : "لا يُرى من موقعك", visible: seen });
      le = A.NextLunarEclipse(le.peak);
    }
    let se = A.SearchLocalSolarEclipse(t0, obs);
    while (se && se.peak.time.ut < A.MakeTime(to).ut) {
      const kind = { partial: "جزئي", annular: "حلقي", total: "كلي" }[se.kind];
      push({ time: iso(se.peak.time), kind: "solar_eclipse", title_ar: "كسوف شمس " + kind + " من موقعك", detail_ar: "حجب " + Math.round(se.obscuration * 100) + "٪ — لا تنظر إلى الشمس دون نظارة كسوف معتمدة", visible: se.peak.altitude > 0 });
      se = A.NextLocalSolarEclipse(se.peak.time, obs);
    }

    // Meteor showers.
    for (let y = from.getUTCFullYear() - 1; y <= to.getUTCFullYear(); y++) {
      E.meteorPeaks(new Date(Date.UTC(y, 0, 1))).forEach(function (m) {
        if (out.some(function (e) { return e.kind === "meteor" && e.code === m.code && Math.abs(Date.parse(e.time) - Date.parse(m.peak)) < 30 * DAY; })) return;
        push({ time: m.peak, kind: "meteor", code: m.code, title_ar: "ذروة زخة " + m.ar, detail_ar: "حتى " + m.zhr + " شهاباً في الساعة في سماء مثالية؛ إضاءة القمر " + Math.round(m.moon_illumination * 100) + "٪" });
      });
    }
    out.sort(function (a, b) { return a.time < b.time ? -1 : 1; });
    return out;
  }

  // ICS (iCalendar) text for events, so they can be added to the phone's calendar. Local-only file.
  function ics(list, calName) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const fmt = function (s) { return new Date(s).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"); };
    const esc = function (s) { return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n"); };
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Marsed SA//Astronomy//AR", "CALSCALE:GREGORIAN", "X-WR-CALNAME:" + esc(calName || "مرصد السعودية — الفلك")];
    list.forEach(function (e, i) {
      const start = e.start || e.time, end = e.end || new Date(Date.parse(start) + 30 * 60000).toISOString();
      lines.push("BEGIN:VEVENT", "UID:" + fmt(start) + "-" + i + "-" + (e.kind || "event") + "@marsed-sa", "DTSTAMP:" + stamp, "DTSTART:" + fmt(start), "DTEND:" + fmt(end),
        "SUMMARY:" + esc(e.title_ar), "DESCRIPTION:" + esc((e.detail_ar || "") + "\nمحسوب بـ Astronomy Engine — مرصد السعودية"), "END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    // RFC 5545 §3.1: lines longer than 75 octets are folded (CRLF + space), never inside a UTF-8 character.
    const fold = function (line) {
      const out = []; let cur = "", n = 0;
      for (const ch of line) {
        const b = ch.codePointAt(0) < 0x80 ? 1 : ch.codePointAt(0) < 0x800 ? 2 : ch.codePointAt(0) < 0x10000 ? 3 : 4;
        if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; n = 0; }
        cur += ch; n += b;
      }
      out.push(cur); return out.join("\r\n ");
    };
    return lines.map(fold).join("\r\n") + "\r\n";
  }

  return { events, closeApproaches, bestView, solarElongation, ics, PL };
});
