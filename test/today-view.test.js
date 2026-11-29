const test = require("node:test");
const assert = require("node:assert/strict");
const TV = require("../src/services/weather/today-view.js");

test("url asks for current, daily and hourly blocks in Saudi time", () => {
  const u = new URL(TV.buildUrl({ lat: 18.2164, lon: 42.5053 }));
  assert.match(u.searchParams.get("current"), /dew_point_2m/);
  assert.match(u.searchParams.get("daily"), /sunrise/);
  assert.equal(u.searchParams.get("timezone"), "Asia/Riyadh");
  assert.throws(() => TV.buildUrl({}), TypeError);
});

test("conditions follow WMO codes and day/night", () => {
  assert.equal(TV.condition(0, 1).text, "مشمس");
  assert.equal(TV.condition(0, 0).icon, "moon");
  assert.equal(TV.condition(95, 1).icon, "storm");
  assert.equal(TV.condition(null, 1).text, "غير متاح");
  assert.equal(TV.condition(42, 1).text, "حالة غير محددة");
});

test("wind direction, UV categories and pressure tendency", () => {
  assert.equal(TV.windFrom(200).long, "جنوبية");
  assert.equal(TV.windFrom(null), null);
  assert.equal(TV.uvCategory(0).id, "low");
  assert.equal(TV.uvCategory(6).id, "high");
  assert.equal(TV.uvCategory(11).id, "extreme");
  assert.equal(TV.uvCategory(-1), null);
  const h = { pressure_msl: [1015, 1015.5, 1016, 1016.4, 1010] };
  assert.equal(TV.pressureTrend(h, 3).label, "يرتفع");
  assert.equal(TV.pressureTrend({ pressure_msl: [1015, 1, 1, 1015.5] }, 3).label, "مستقر");
  assert.equal(TV.pressureTrend(h, 4).label, "ينخفض");
  assert.equal(TV.pressureTrend(h, 2), null);
});

test("moon phase: known full moon 2026-11-24 and new moon 2026-11-09", () => {
  const full = TV.moon(new Date(Date.UTC(2026, 10, 24, 15)));
  assert.ok(full.illumination > 0.97, "illumination " + full.illumination);
  assert.equal(full.name, "بدر");
  const nm = TV.moon(new Date(Date.UTC(2026, 10, 9, 8)));
  assert.ok(nm.illumination < 0.03, "illumination " + nm.illumination);
});

test("summary is built only from numbers present", () => {
  assert.equal(TV.summary({ precip_prob: 10, precip_sum: 0, wind_max: 12, tmax: 21, tmin: 13 }), "لا مطر يُذكر اليوم.");
  assert.match(TV.summary({ precip_prob: 80, wind_max: 45 }), /فرصة مطر مرتفعة.*ورياح نشطة/);
  assert.equal(TV.summary(null), null);
});

test("shape keeps missing values null and starts hours at the current hour", () => {
  const time = ["2026-11-29T19:00", "2026-11-29T20:00", "2026-11-29T21:00", "2026-11-29T22:00"];
  const p = {
    current: { time: "2026-11-29T21:00", temperature_2m: 15.1, is_day: 0, weather_code: 0, pressure_msl: 1019 },
    hourly: { time, temperature_2m: [17, 16, 15, 14], pressure_msl: [1017, 1018, 1018.5, 1019], is_day: [0, 0, 0, 0], weather_code: [0, 0, 0, 0] },
    daily: { time: ["2026-11-29"], temperature_2m_max: [21], temperature_2m_min: [13], precipitation_probability_max: [5], sunrise: ["2026-11-29T06:25"], sunset: ["2026-11-29T17:33"] }
  };
  const s = TV.shape(p, "2026-11-29T21:01");
  assert.equal(s.now.temp, 15.1);
  assert.equal(s.now.humidity, null);
  assert.equal(s.now.cond.text, "صافٍ");
  assert.equal(s.hours[0].time, "2026-11-29T21:00");
  assert.equal(s.hours.length, 2);
  assert.deepEqual(s.week_range, { min: 13, max: 21 });
  assert.throws(() => TV.shape({}), TypeError);
});
