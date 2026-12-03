// "Is tonight good for stargazing?" — an hourly score (0–10) for the dark hours, from forecast
// clouds (low/mid/high), humidity, dust (aerosol optical depth), wind and the Moon's light.
// Every factor is returned with its value so the page can show why a score is what it is.
// It is a transparency/darkness estimate from model forecasts — not a measurement and not
// astronomical "seeing" (air turbulence), which these sources do not provide.
(function (root, factory) {
  const E = (root && root.SkyEngine) || (typeof require === "function" ? require("./sky-engine.js") : null);
  const api = factory(E);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NightQuality = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";
  const FORECAST_VARS = ["cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "relative_humidity_2m", "wind_speed_10m", "visibility"];
  const AIR_VARS = ["aerosol_optical_depth", "dust"];

  // Coordinates are rounded to 0.1° (≈ 11 km) before they leave the device.
  function round1(v) { return Math.round(Number(v) * 10) / 10; }
  function forecastUrl(lat, lon) {
    return "https://api.open-meteo.com/v1/forecast?latitude=" + round1(lat).toFixed(1) + "&longitude=" + round1(lon).toFixed(1) +
      "&hourly=" + FORECAST_VARS.join(",") + "&forecast_days=3&timezone=GMT&timeformat=unixtime";
  }
  function airUrl(lat, lon) {
    return "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + round1(lat).toFixed(1) + "&longitude=" + round1(lon).toFixed(1) +
      "&hourly=" + AIR_VARS.join(",") + "&forecast_days=3&timezone=GMT&timeformat=unixtime";
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }

  // Factor model (each 0–1; 1 = no penalty). Thresholds are documented in docs/NIGHT_SKY.md.
  function factors(h) {
    const out = {};
    // Clouds: low and mid clouds block; thin high cloud mostly dims, so it counts 60 %.
    const lo = num(h.cloud_low), mi = num(h.cloud_mid), hi = num(h.cloud_high);
    const cloud = lo === null && mi === null && hi === null ? null : Math.max(lo || 0, mi || 0, 0.6 * (hi || 0));
    out.cloud = { value: cloud, f: cloud === null ? null : clamp(1 - cloud / 100, 0, 1) };
    // Dust / aerosols: AOD ≤ 0.1 clean, ≥ 0.7 very hazy.
    const aod = num(h.aod);
    out.aod = { value: aod, f: aod === null ? null : clamp(1 - (aod - 0.1) / 0.6, 0.1, 1) };
    // Humidity: haze and dew above ~75 %.
    const rh = num(h.rh);
    out.humidity = { value: rh, f: rh === null ? null : clamp(1 - Math.max(0, rh - 75) / 50, 0.5, 1) };
    // Wind: unsteady telescopes and blowing dust above ~25 km/h.
    const w = num(h.wind);
    out.wind = { value: w, f: w === null ? null : clamp(1 - Math.max(0, w - 25) / 50, 0.7, 1) };
    // Moonlight: a bright Moon above the horizon washes out faint stars.
    const mAlt = num(h.moon_alt), mIll = num(h.moon_ill);
    const moon = mAlt === null || mIll === null ? null : mAlt <= 0 ? 0 : mIll * Math.min(1, 0.4 + Math.sin(mAlt * Math.PI / 180));
    out.moon = { value: moon === null ? null : { alt: mAlt, illumination: mIll }, f: moon === null ? null : 1 - 0.6 * moon };
    return out;
  }

  function label(score) {
    if (score === null) return { id: "unknown", ar: "لا تتوفر بيانات كافية" };
    if (score >= 8) return { id: "excellent", ar: "ممتازة للرصد" };
    if (score >= 6) return { id: "good", ar: "جيدة" };
    if (score >= 4) return { id: "fair", ar: "مقبولة" };
    if (score >= 2) return { id: "poor", ar: "ضعيفة" };
    return { id: "bad", ar: "غير مناسبة" };
  }

  // A score needs the cloud factor; other missing factors are reported and left out (not guessed).
  function score(h) {
    const f = factors(h), missing = [];
    if (f.cloud.f === null) return { score: null, factors: f, missing: ["cloud"], label: label(null) };
    let s = 10;
    ["cloud", "aod", "humidity", "wind", "moon"].forEach(function (k) { if (f[k].f === null) missing.push(k); else s *= f[k].f; });
    s = Math.round(s * 10) / 10;
    return { score: s, factors: f, missing: missing, label: label(s) };
  }

  // Merge the two Open-Meteo responses into hourly rows and add the Sun and Moon from SkyEngine.
  function hourly(forecast, air, obs) {
    const t = forecast && forecast.hourly && forecast.hourly.time; if (!Array.isArray(t)) throw new TypeError("forecast without hourly.time");
    // Times: unix seconds (timeformat=unixtime) or ISO text in GMT ("2026-12-02T18:00").
    const ms = function (x) { return typeof x === "number" ? x * 1000 : Date.parse(/Z|[+-]\d\d:?\d\d$/.test(x) ? x : x + "Z"); };
    const H = forecast.hourly, aIdx = {};
    if (air && air.hourly && Array.isArray(air.hourly.time)) air.hourly.time.forEach(function (x, i) { aIdx[ms(x)] = i; });
    return t.map(function (ts, i) {
      const d = new Date(ms(ts)), fr = E.frame(d, obs), sun = E.sun(fr), moon = E.moon(fr), j = aIdx[ms(ts)];
      return {
        time: d.toISOString(), sun_alt: sun.alt, moon_alt: moon.alt, moon_ill: moon.illumination,
        cloud_low: H.cloud_cover_low ? H.cloud_cover_low[i] : null, cloud_mid: H.cloud_cover_mid ? H.cloud_cover_mid[i] : null, cloud_high: H.cloud_cover_high ? H.cloud_cover_high[i] : null,
        rh: H.relative_humidity_2m ? H.relative_humidity_2m[i] : null, wind: H.wind_speed_10m ? H.wind_speed_10m[i] : null, visibility_m: H.visibility ? H.visibility[i] : null,
        aod: j === undefined ? null : air.hourly.aerosol_optical_depth[j], dust: j === undefined ? null : air.hourly.dust[j],
      };
    });
  }

  // Dark hours of the coming night (Sun below −12°, nautical twilight or darker), scored.
  function night(rows, from) {
    const start = from.getTime();
    const dark = rows.filter(function (r) { return Date.parse(r.time) >= start - 3600000 && r.sun_alt < -12; });
    // Keep only the first continuous dark spell (tonight).
    const out = [];
    for (let i = 0; i < dark.length; i++) { if (i && Date.parse(dark[i].time) - Date.parse(dark[i - 1].time) > 3600000) break; out.push(Object.assign({}, dark[i], score(dark[i]))); }
    let best = null; out.forEach(function (r) { if (r.score !== null && (!best || r.score > best.score)) best = r; });
    const scored = out.filter(function (r) { return r.score !== null; });
    const avg = scored.length ? Math.round(scored.reduce(function (a, r) { return a + r.score; }, 0) / scored.length * 10) / 10 : null;
    return { hours: out, best: best, average: avg, label: label(avg) };
  }

  // Main limiting factor for one hour (for a plain-language reason).
  function mainReason(r) {
    const names = { cloud: "الغيوم", aod: "الغبار والعوالق", humidity: "الرطوبة", wind: "الرياح", moon: "ضوء القمر" };
    let worst = null;
    Object.keys(names).forEach(function (k) { const f = r.factors[k].f; if (f !== null && (worst === null || f < r.factors[worst].f)) worst = k; });
    return worst && r.factors[worst].f < 0.85 ? names[worst] : null;
  }

  return { FORECAST_VARS, AIR_VARS, forecastUrl, airUrl, factors, score, label, hourly, night, mainReason, round1 };
});
