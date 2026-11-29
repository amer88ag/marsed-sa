// Air quality and dust (research stage).
// Source: Open-Meteo Air Quality API, driven by Copernicus CAMS global
// forecasts (~0.4°, ~45 km). These are model estimates, not station readings.
// Thresholds used for labels are cited: US EPA AQI breakpoints for the index
// categories and WHO 2021 24-hour guideline levels for PM10 (45 µg/m³) and
// PM2.5 (15 µg/m³). Dust has no WHO guideline of its own, so it is shown as a
// value and compared only against the PM10 guideline as context.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AirQuality = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HOURLY = Object.freeze(["pm10", "pm2_5", "dust", "aerosol_optical_depth", "us_aqi", "ozone", "nitrogen_dioxide"]);
  const WHO_24H = Object.freeze({ pm10: 45, pm2_5: 15 });

  // US EPA AQI categories (upper bounds inclusive).
  const AQI = Object.freeze([
    { max: 50, id: "good", label: "جيد" },
    { max: 100, id: "moderate", label: "مقبول" },
    { max: 150, id: "sensitive", label: "غير صحي للفئات الحساسة" },
    { max: 200, id: "unhealthy", label: "غير صحي" },
    { max: 300, id: "very_unhealthy", label: "غير صحي جداً" },
    { max: Infinity, id: "hazardous", label: "خطر" }
  ]);

  function isNum(v) { return typeof v === "number" && Number.isFinite(v); }

  function buildUrl(location, days) {
    if (!location || !isNum(location.lat) || !isNum(location.lon)) throw new TypeError("A location with finite lat/lon is required");
    const q = new URLSearchParams({
      latitude: String(location.lat), longitude: String(location.lon),
      hourly: HOURLY.join(","), current: "us_aqi,pm10,pm2_5,dust",
      forecast_days: String(Math.min(5, Math.max(1, days || 3))), timezone: "Asia/Riyadh"
    });
    return "https://air-quality-api.open-meteo.com/v1/air-quality?" + q.toString();
  }

  function aqiCategory(v) {
    if (!isNum(v) || v < 0) return null;
    return AQI.find(function (c) { return v <= c.max; });
  }

  function normalize(payload) {
    if (!payload || !payload.hourly || !Array.isArray(payload.hourly.time)) throw new TypeError("Air-quality response has no hourly.time array");
    const h = payload.hourly, n = h.time.length, series = {};
    HOURLY.forEach(function (k) {
      const raw = Array.isArray(h[k]) ? h[k] : [];
      series[k] = Array.from({ length: n }, function (_, i) { return isNum(raw[i]) && raw[i] >= 0 ? raw[i] : null; });
    });
    const c = payload.current || {};
    const current = {};
    ["us_aqi", "pm10", "pm2_5", "dust"].forEach(function (k) { current[k] = isNum(c[k]) && c[k] >= 0 ? c[k] : null; });
    current.time = typeof c.time === "string" ? c.time : null;
    return { times: h.time.slice(), series: series, current: current };
  }

  // Mean over the `hours` rows starting at index `from`; null unless complete.
  function windowMean(arr, from, hours) {
    let s = 0, k = 0;
    for (let i = from; i < from + hours && i < arr.length; i++) if (isNum(arr[i])) { s += arr[i]; k++; }
    return { mean: k === hours ? s / k : null, covered: k, hours: hours };
  }

  // Peak value and its time between [from, from+hours).
  function peak(arr, times, from, hours) {
    let best = null;
    for (let i = from; i < from + hours && i < arr.length; i++) if (isNum(arr[i]) && (!best || arr[i] > best.value)) best = { value: arr[i], time: times[i] };
    return best;
  }

  function indexFrom(times, nowLocal) {
    const key = String(nowLocal).slice(0, 13);
    const i = times.findIndex(function (t) { return String(t).slice(0, 13) === key; });
    return i < 0 ? 0 : i;
  }

  // Summary for the next 24 h from now: WHO comparisons and dust peak.
  function summarize(data, nowLocal) {
    const at = indexFrom(data.times, nowLocal);
    const pm10 = windowMean(data.series.pm10, at, 24), pm25 = windowMean(data.series.pm2_5, at, 24);
    return {
      from_index: at,
      aqi_now: data.current.us_aqi,
      aqi_category: aqiCategory(data.current.us_aqi),
      pm10_24h: pm10, pm25_24h: pm25,
      pm10_exceeds_who: pm10.mean === null ? null : pm10.mean > WHO_24H.pm10,
      pm25_exceeds_who: pm25.mean === null ? null : pm25.mean > WHO_24H.pm2_5,
      dust_peak_24h: peak(data.series.dust, data.times, at, 24),
      dust_peak_72h: peak(data.series.dust, data.times, at, 72),
      aqi_peak_72h: peak(data.series.us_aqi, data.times, at, 72)
    };
  }

  return { HOURLY, WHO_24H, AQI, buildUrl, aqiCategory, normalize, windowMean, peak, summarize };
});
