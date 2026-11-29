const test = require("node:test");
const assert = require("node:assert/strict");
const AQ = require("../src/services/air/air-quality.js");

const times = Array.from({ length: 72 }, (_, i) => new Date(Date.UTC(2026, 10, 29, i)).toISOString().slice(0, 13) + ":00");
const fill = (f) => times.map((_, i) => f(i));

test("url targets the CAMS-based air-quality endpoint in Saudi time", () => {
  const u = new URL(AQ.buildUrl({ lat: 24.7, lon: 46.7 }, 3));
  assert.equal(u.hostname, "air-quality-api.open-meteo.com");
  assert.match(u.searchParams.get("hourly"), /dust/);
  assert.equal(u.searchParams.get("timezone"), "Asia/Riyadh");
  assert.throws(() => AQ.buildUrl({ lat: "x", lon: 1 }), TypeError);
});

test("US EPA AQI categories at their boundaries", () => {
  assert.equal(AQ.aqiCategory(0).id, "good");
  assert.equal(AQ.aqiCategory(50).id, "good");
  assert.equal(AQ.aqiCategory(51).id, "moderate");
  assert.equal(AQ.aqiCategory(150).id, "sensitive");
  assert.equal(AQ.aqiCategory(201).id, "very_unhealthy");
  assert.equal(AQ.aqiCategory(500).id, "hazardous");
  assert.equal(AQ.aqiCategory(-3), null);
  assert.equal(AQ.aqiCategory(null), null);
});

test("normalize drops negative/invalid values and tolerates missing series", () => {
  const d = AQ.normalize({ hourly: { time: ["a", "b"], pm10: [10, -1], dust: ["x", 5] }, current: { us_aqi: 42 } });
  assert.deepEqual(d.series.pm10, [10, null]);
  assert.deepEqual(d.series.dust, [null, 5]);
  assert.deepEqual(d.series.ozone, [null, null]);
  assert.equal(d.current.us_aqi, 42);
  assert.equal(d.current.pm10, null);
  assert.throws(() => AQ.normalize({}), TypeError);
});

test("WHO 24-hour comparison is computed only on complete windows", () => {
  const d = AQ.normalize({ hourly: { time: times, pm10: fill(i => (i < 24 ? 120 : 20)), pm2_5: fill(() => 10), dust: fill(i => (i === 40 ? 300 : 50)), us_aqi: fill(() => 80) }, current: { us_aqi: 80 } });
  const s = AQ.summarize(d, times[0]);
  assert.equal(s.pm10_24h.mean, 120);
  assert.equal(s.pm10_exceeds_who, true);
  assert.equal(s.pm25_exceeds_who, false);
  assert.equal(s.dust_peak_24h.value, 50);
  assert.equal(s.dust_peak_72h.value, 300);
  assert.equal(s.dust_peak_72h.time, times[40]);
  assert.equal(s.aqi_category.id, "moderate");
  const gap = AQ.normalize({ hourly: { time: times, pm10: fill(i => (i === 5 ? null : 60)) } });
  const g = AQ.summarize(gap, times[0]);
  assert.equal(g.pm10_24h.mean, null);
  assert.equal(g.pm10_exceeds_who, null);
  assert.equal(g.pm10_24h.covered, 23);
});
