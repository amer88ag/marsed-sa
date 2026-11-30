// Regression tests for the 2026-11-30 UI review (app/, layers/, shared dock).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const TV = require("../src/services/weather/today-view.js");
const FG = require("../src/services/weather/field-grid.js");

const days = [
  { date: "2026-11-30", sunrise: "2026-11-30T06:25", sunset: "2026-11-30T17:33", precip_sum: 0, precip_prob: 10, tmax: 21, tmin: 13, wind_max: 12 },
  { date: "2026-12-01", sunrise: "2026-12-01T06:26", sunset: "2026-12-01T17:33" }
];

// ---- 1. Dew point is its own quantity -------------------------------------
test("dew point: value, wording and spread come from dew point, not humidity", () => {
  const d = TV.dewInfo(15, 9);
  assert.equal(d.value, 9);
  assert.equal(d.label, "هواء جاف");
  assert.equal(d.spread, 6);
  assert.equal(d.near_saturation, false);
  assert.equal(TV.dewInfo(20, 18.5).label, "رطب نسبياً");
  assert.equal(TV.dewInfo(12, 11).near_saturation, true);
});
test("dew point: zero and negative are real values; missing stays missing", () => {
  assert.equal(TV.dewInfo(5, 0).value, 0);
  assert.equal(TV.dewInfo(5, 0).label, "هواء جاف");
  assert.equal(TV.dewInfo(2, -4).spread, 6);
  assert.deepEqual(TV.dewInfo(15, null), { value: null, label: "غير متاح", spread: null, near_saturation: null });
  assert.equal(TV.dewInfo(null, 9).spread, null);
});
test("app page: dew tile is labelled as dew point and separated from relative humidity", () => {
  const html = fs.readFileSync("app/index.html", "utf8");
  assert.match(html, /نقطة الندى<\/h3><div class="sub">درجة يتشبع عندها الهواء \(ليست الرطوبة النسبية\)/);
  assert.match(html, /الرطوبة النسبية<\/h3>/);
  assert.match(html, /TodayView\.dewInfo\(n\.temp,n\.dew\)/);
  assert.doesNotMatch(html, /n\.dew<10\?"جو جاف"/);
});

// ---- 2. Sunrise / sunset follows the real clock ---------------------------
test("sun: daytime fraction matches the real time", () => {
  const s = TV.sunState("2026-11-30T12:00", days);
  assert.equal(s.phase, "day");
  assert.ok(Math.abs(s.fraction - (335 / 668)) < 1e-9);
  assert.equal(s.next.kind, "sunset");
  assert.equal(s.next.in_minutes, 333);
});
test("sun: before sunrise points to today's sunrise", () => {
  const s = TV.sunState("2026-11-30T04:10", days);
  assert.equal(s.phase, "before_sunrise");
  assert.equal(s.fraction, null);
  assert.deepEqual([s.next.kind, s.next.day, s.next.time], ["sunrise", "اليوم", "2026-11-30T06:25"]);
});
test("sun: after sunset points to tomorrow's sunrise, not today's", () => {
  const s = TV.sunState("2026-11-30T21:01", days);
  assert.equal(s.phase, "after_sunset");
  assert.deepEqual([s.next.kind, s.next.day, s.next.time], ["sunrise", "غداً", "2026-12-01T06:26"]);
  assert.equal(s.next.in_minutes, 9 * 60 + 25);
});
test("sun: edges and missing data", () => {
  assert.equal(TV.sunState("2026-11-30T06:25", days).phase, "day");
  assert.equal(TV.sunState("2026-11-30T06:25", days).fraction, 0);
  assert.equal(TV.sunState("2026-11-30T17:33", days).fraction, 1);
  assert.equal(TV.sunState("2026-11-30T21:00", [days[0]]).next, null);         // no tomorrow
  assert.equal(TV.sunState("2026-12-05T12:00", days).phase, null);            // date not in forecast
  assert.equal(TV.sunState("2026-11-30T12:00", [{ date: "2026-11-30" }]).phase, null);
  assert.equal(TV.sunState(null, days).phase, null);
});
test("app page: the sun arc uses the real local time, not the model timestamp", () => {
  const html = fs.readFileSync("app/index.html", "utf8");
  assert.match(html, /TodayView\.sunState\(nowLocal,v\.days\)/);
  assert.doesNotMatch(html, /Date\.parse\(v\.time\+":00Z"\)/);
  assert.match(html, /render\(TodayView\.shape\(payload,nowLocal\),aq,nowLocal\)/);
});

// ---- 5 & 7. Rain quantities and advice ------------------------------------
const hours = n => Array.from({ length: n }, (_, i) => ({ time: "2026-11-30T" + String(21 + i).padStart(2, "0").replace(/^2[4-9]|^3\d/, m => String(m - 24).padStart(2, "0")) + ":00", prob: 0, precip: 0 }));
test("rain info keeps now / next 12 h / whole day separate", () => {
  const h = hours(12); h[4].prob = 70; h[4].precip = 1.2;
  const r = TV.rainInfo({ now: { precip: 0 }, hours: h, days: [{ precip_sum: 3.4, precip_prob: 40 }] });
  assert.equal(r.now_mm, 0);
  assert.equal(r.next12_max_prob, 70);
  assert.equal(r.next12_max_at, h[4].time);
  assert.equal(r.next12_mm, 1.2);
  assert.equal(r.today_mm, 3.4);
  assert.equal(r.today_prob_max, 40);
});
test("rain info: missing values are null, zeros are zeros", () => {
  const r = TV.rainInfo({ now: { precip: null }, hours: [{ time: "t", prob: null, precip: null }], days: [{ precip_sum: null, precip_prob: null }] });
  assert.deepEqual([r.now_mm, r.next12_max_prob, r.next12_mm, r.today_mm], [null, null, null, null]);
  const z = TV.rainInfo({ now: { precip: 0 }, hours: hours(3), days: [{ precip_sum: 0, precip_prob: 0 }] });
  assert.deepEqual([z.now_mm, z.next12_max_prob, z.next12_mm, z.today_mm], [0, 0, 0, 0]);
});
test("advice never says 'no rain' when the coming hours carry a rain chance", () => {
  const h = hours(12); h[6].prob = 65;
  const a = TV.advice({ hours: h, days });          // daily max says only 10 %
  assert.equal(a.level, "rain");
  assert.match(a.text, /مطر محتمل خلال الساعات الـ12 القادمة \(أعلى احتمال 65٪/);
  assert.doesNotMatch(a.text, /لا مطر/);
  const h2 = hours(12); h2[2].prob = 35;
  assert.equal(TV.advice({ hours: h2, days }).level, "possible");
  const h3 = hours(12); h3[1].precip = 1.5;           // amount without probability still counts
  assert.equal(TV.advice({ hours: h3, days }).level, "rain");
});
test("advice: dry only with data; unknown when probability is missing", () => {
  assert.equal(TV.advice({ hours: hours(12), days }).level, "dry");
  const miss = hours(12).map(h => ({ time: h.time, prob: null, precip: null }));
  const a = TV.advice({ hours: miss, days });
  assert.equal(a.level, "unknown");
  assert.doesNotMatch(a.text, /لا مطر متوقع/);
  assert.equal(TV.advice({ hours: [], days }).level, "unknown");
  const partial = hours(12); partial[3].prob = null;
  assert.match(TV.advice({ hours: partial, days }).text, /ناقصة لبعض الساعات/);
});
test("app page: advice comes from hourly data, and rain labels are distinct", () => {
  const html = fs.readFileSync("app/index.html", "utf8");
  assert.match(html, /TodayView\.advice\(v\)/);
  assert.doesNotMatch(html, /\$\("note"\)\.textContent=v\.summary/);
  for (const label of ["الهطول الآن", "المتوقع خلال 12 ساعة", "مجموع اليوم كاملاً", "من 00:00 إلى 24:00"]) assert.ok(html.includes(label), label);
  assert.ok(!html.includes("آخر 15 دقيقة"), "the current-rain window is read from the response, not hard-coded");
  assert.match(html, /ri\.now_window_min/);
  assert.ok(!html.includes(">فرصة المطر<"), "ambiguous 'فرصة المطر' label removed");
});

// ---- 6. Pressure type ----------------------------------------------------
test("pressure is labelled as reduced to mean sea level everywhere it is shown", () => {
  const app = fs.readFileSync("app/index.html", "utf8");
  assert.match(app, /الضغط<\/h3><div class="sub">معدَّل إلى مستوى سطح البحر \(MSL\)/);
  assert.ok(app.includes("pressure_msl") || fs.readFileSync("src/services/weather/today-view.js", "utf8").includes("pressure_msl"));
  const MC = require("../src/services/weather/model-comparison.js");
  assert.match(MC.VARIABLES.find(v => v.key === "pressure_msl").label, /مستوى سطح البحر/);
});

// ---- 3. Map legend matches the colours actually drawn ----------------------
test("layers legend: each row's range matches color()", () => {
  for (const v of ["wind_speed_10m", "temperature_2m", "cloud_cover", "precipitation"]) {
    const s = FG.SCALES[v], rows = FG.legend(v);
    assert.equal(rows.length, s.colors.length, v);
    rows.forEach((row, i) => {
      const lo = s.stops[i], hi = s.stops[i + 1];
      assert.equal(FG.color(v, lo), row.color, v + " lower bound " + lo);
      if (hi !== undefined) assert.equal(FG.color(v, hi - 0.01), row.color, v + " just below " + hi);
    });
  }
  assert.equal(FG.legend("wind_speed_10m")[0].label, "أقل من 20");
  assert.equal(FG.color("wind_speed_10m", 3), FG.legend("wind_speed_10m")[0].color);
  assert.equal(FG.legend("precipitation")[0].label, "0.1–0.5");
  assert.deepEqual(FG.legend("nope"), []);
});
test("layers page shows unit, data time and source", () => {
  const html = fs.readFileSync("layers/index.html", "utf8");
  assert.match(html, /FieldGrid\.legend\(cur\)/);
  assert.match(html, /الوحدة: /);
  assert.match(html, /id="meta"/);
  assert.match(html, /المصدر: Open-Meteo/);
  assert.match(html, /وقت القيمة المعروضة/);
});

// ---- 4. Bottom dock and the iPhone safe area -------------------------------
test("dock reserves its measured height (incl. safe area) and never scrolls the page", () => {
  const js = fs.readFileSync("assets/js/app-shell.js", "utf8");
  assert.match(js, /--dock-h/);
  assert.match(js, /env\(safe-area-inset-bottom\)/);
  assert.match(js, /padding-bottom:calc\(var\(--dock-h,112px\) \+ 18px\)/);
  assert.match(js, /white-space:nowrap/);
  assert.doesNotMatch(js, /scrollIntoView/);
  assert.match(js, /observe\(dock, \{ box: "border-box" \}\)/, "padding changes (safe area) must re-measure the dock");
  const css = fs.readFileSync("assets/css/app-skin.css", "utf8");
  assert.doesNotMatch(css, /padding-bottom:calc\(92px/);
});
test("every page with the dock opts into the iPhone safe area", () => {
  for (const p of ["app", "air", "layers", "models", "elevation", "seasons", "flights", "sat-radar", "earth-memory", "satellite", "events"]) {
    const html = fs.readFileSync(p + "/index.html", "utf8");
    assert.match(html, /app-shell\.js/, p);
    assert.match(html, /viewport-fit=cover/, p);
  }
});

test("current-rain window comes from the response's interval field", () => {
  const base = { current: { time: "2026-11-30T01:00", precipitation: 0.2 }, daily: { time: ["2026-11-30"] }, hourly: { time: [] } };
  const withI = TV.shape({ ...base, current: { ...base.current, interval: 900 } }, "2026-11-30T01:05");
  assert.equal(TV.rainInfo(withI).now_window_min, 15);
  assert.equal(TV.rainInfo(withI).now_mm, 0.2);
  const noI = TV.shape(base, "2026-11-30T01:05");
  assert.equal(TV.rainInfo(noI).now_window_min, null);
  assert.equal(TV.rainInfo(TV.shape({ ...base, current: { ...base.current, interval: 0 } }, "2026-11-30T01:05")).now_window_min, null);
});

// ---- Round 2 (2026-11-30 05:56 review) -------------------------------------
test("pressure tendency works between 00:00 and 03:00 (yesterday's hours are requested)", () => {
  assert.equal(new URL(TV.buildUrl({ lat: 18.2, lon: 42.5 })).searchParams.get("past_days"), "1");
  const time = [], p = [];
  for (const d of ["2026-11-29", "2026-11-30"]) for (let h = 0; h < 24; h++) { time.push(d + "T" + String(h).padStart(2, "0") + ":00"); p.push(1015 + (d === "2026-11-30" ? 2 : 0)); }
  const payload = {
    current: { time: "2026-11-30T01:00", pressure_msl: 1017 },
    hourly: { time, pressure_msl: p },
    daily: { time: ["2026-11-29", "2026-11-30", "2026-12-01"], temperature_2m_max: [19, 21, 22], temperature_2m_min: [12, 13, 14], sunrise: ["2026-11-29T06:24", "2026-11-30T06:25", "2026-12-01T06:26"], sunset: ["2026-11-29T17:33", "2026-11-30T17:33", "2026-12-01T17:33"] }
  };
  for (const now of ["2026-11-30T00:10", "2026-11-30T01:30", "2026-11-30T02:59"]) {
    const v = TV.shape(payload, now);
    assert.notEqual(v.pressure_trend, null, now);
    assert.equal(v.pressure_trend.label, "يرتفع", now);
  }
  const v = TV.shape(payload, "2026-11-30T01:30");
  assert.equal(v.days[0].date, "2026-11-30", "yesterday is not shown as today");
  assert.equal(v.days.length, 2);
  assert.deepEqual(v.week_range, { min: 13, max: 22 });
  assert.equal(v.hours[0].time, "2026-11-30T01:00");
  assert.equal(TV.sunState("2026-11-30T01:30", v.days).next.time, "2026-11-30T06:25");
});
test("feels-like is compared with the air temperature in words", () => {
  assert.equal(TV.feelsInfo(15, 14.1).label, "قريب من الحرارة الفعلية");
  assert.equal(TV.feelsInfo(15, 11.6).label, "أبرد من الحرارة الفعلية بـ3°");
  assert.equal(TV.feelsInfo(38, 44).label, "أدفأ من الحرارة الفعلية بـ6°");
  assert.equal(TV.feelsInfo(0, 0).label, "قريب من الحرارة الفعلية");
  assert.equal(TV.feelsInfo(2, -3).value, -3);
  assert.deepEqual(TV.feelsInfo(15, null), { value: null, diff: null, label: "غير متاح" });
  assert.equal(TV.feelsInfo(null, 12).diff, null);
});
test("hour strip is chronological, marks 'now' and the day change", () => {
  const hours = ["2026-11-30T22:00", "2026-11-30T23:00", "2026-12-01T00:00", "2026-12-01T01:00"].map(time => ({ time }));
  const l = TV.hourLabels(hours, "2026-11-30T22:40");
  assert.deepEqual(l.map(x => x.label), ["الآن", "23:00", "00:00", "01:00"]);
  assert.deepEqual(l.map(x => x.day), [null, null, "غداً", null]);
  for (let i = 1; i < hours.length; i++) assert.ok(hours[i].time > hours[i - 1].time);
  const later = TV.hourLabels([{ time: "2026-12-02T00:00" }], "2026-11-30T23:10");
  assert.equal(later[0].label, "00:00");
  assert.equal(later[0].day, "الأربعاء");
  assert.deepEqual(TV.hourLabels([], "x"), []);
  // shape() keeps API order and starts at the current hour.
  const time = Array.from({ length: 6 }, (_, i) => "2026-11-30T" + String(20 + i > 23 ? 20 + i - 24 : 20 + i).padStart(2, "0") + ":00").map((t, i) => (i >= 4 ? t.replace("2026-11-30", "2026-12-01") : t));
  const v = TV.shape({ current: { time: "2026-11-30T21:00" }, hourly: { time, temperature_2m: [1, 2, 3, 4, 5, 6] }, daily: { time: ["2026-11-30", "2026-12-01"] } }, "2026-11-30T21:15");
  assert.deepEqual(v.hours.map(h => h.time), time.slice(1));
});
test("app page: clear current card, ordered hours, corrected sources sentence", () => {
  const html = fs.readFileSync("app/index.html", "utf8");
  assert.match(html, /TodayView\.feelsInfo\(n\.temp,n\.feels\)/);
  assert.match(html, /TodayView\.hourLabels\(v\.hours,nowLocal\)/);
  assert.match(html, /صغرى اليوم <b id="rangeMin">/);
  assert.match(html, /عظمى اليوم <b id="rangeMax">/);
  assert.match(html, /قيمة النموذج للساعة /);
  assert.doesNotMatch(html, /ضغط المحطة وجودة الهواء/);
  assert.match(html, /الضغط المعروض معدَّل إلى مستوى سطح البحر \(MSL\) وليس ضغط المحطة\./);
  const js = fs.readFileSync("assets/js/app-shell.js", "utf8");
  assert.match(js, /scroll-padding-bottom/);
});
