// Data shaping for the mobile "today" interface (app/).
// Source: Open-Meteo Forecast API (model output, not station observation).
// Every label here is derived from a stated rule; nothing is filled in when a
// value is missing — callers render "—" for null.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.TodayView = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CURRENT = ["temperature_2m", "apparent_temperature", "relative_humidity_2m", "is_day", "precipitation", "weather_code", "cloud_cover", "pressure_msl", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "dew_point_2m", "uv_index"];
  const DAILY = ["weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum", "precipitation_probability_max", "wind_speed_10m_max", "wind_direction_10m_dominant", "sunrise", "sunset", "uv_index_max"];
  const HOURLY = ["temperature_2m", "precipitation_probability", "precipitation", "weather_code", "pressure_msl", "is_day"];

  function isNum(v) { return typeof v === "number" && Number.isFinite(v); }
  function num(v) { return isNum(v) ? v : null; }

  function buildUrl(loc) {
    if (!loc || !isNum(loc.lat) || !isNum(loc.lon)) throw new TypeError("A location with finite lat/lon is required");
    const q = new URLSearchParams({ latitude: String(loc.lat), longitude: String(loc.lon), current: CURRENT.join(","), daily: DAILY.join(","), hourly: HOURLY.join(","), forecast_days: "7",
      // Yesterday's hours are requested so the 3-hour pressure tendency also works
      // between 00:00 and 03:00; shape() drops yesterday from the daily list.
      past_days: "1", timezone: "Asia/Riyadh" });
    return "https://api.open-meteo.com/v1/forecast?" + q.toString();
  }

  // WMO weather codes (Open-Meteo documentation) → Arabic text + icon key.
  function condition(code, isDay) {
    const c = Number(code), night = isDay === 0;
    if (code === null || code === undefined || !Number.isFinite(c)) return { text: "غير متاح", icon: "na" };
    if (c === 0) return { text: night ? "صافٍ" : "مشمس", icon: night ? "moon" : "sun" };
    if (c === 1 || c === 2) return { text: "غائم جزئياً", icon: night ? "moon-cloud" : "sun-cloud" };
    if (c === 3) return { text: "غائم", icon: "cloud" };
    if (c === 45 || c === 48) return { text: "ضباب", icon: "fog" };
    if ([51, 53, 55, 56, 57].includes(c)) return { text: "رذاذ", icon: "drizzle" };
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return { text: c === 65 || c === 82 ? "أمطار غزيرة" : "أمطار", icon: "rain" };
    if ([71, 73, 75, 77, 85, 86].includes(c)) return { text: "ثلوج", icon: "snow" };
    if ([95, 96, 99].includes(c)) return { text: "عواصف رعدية", icon: "storm" };
    return { text: "حالة غير محددة", icon: "na" };
  }

  const DIRS = ["ش", "ش ق", "ق", "ج ق", "ج", "ج غ", "غ", "ش غ"];
  const DIRS_LONG = ["شمالية", "شمالية شرقية", "شرقية", "جنوبية شرقية", "جنوبية", "جنوبية غربية", "غربية", "شمالية غربية"];
  function windFrom(deg) {
    if (!isNum(deg)) return null;
    const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return { short: DIRS[i], long: DIRS_LONG[i], deg: deg };
  }

  // WHO / WMO UV index categories.
  function uvCategory(v) {
    if (!isNum(v) || v < 0) return null;
    if (v < 3) return { id: "low", label: "منخفض" };
    if (v < 6) return { id: "moderate", label: "متوسط" };
    if (v < 8) return { id: "high", label: "مرتفع" };
    if (v < 11) return { id: "very_high", label: "مرتفع جداً" };
    return { id: "extreme", label: "شديد" };
  }

  // 3-hour pressure tendency (rule of thumb used in synoptic practice:
  // change of 1 hPa or more in 3 h counts as rising/falling).
  function pressureTrend(hourly, at) {
    if (!hourly || at < 3) return null;
    const a = hourly.pressure_msl[at - 3], b = hourly.pressure_msl[at];
    if (!isNum(a) || !isNum(b)) return null;
    const d = b - a;
    return { delta: d, label: d >= 1 ? "يرتفع" : d <= -1 ? "ينخفض" : "مستقر" };
  }

  // Moon illumination and phase from the mean synodic month, referenced to
  // the new moon of 2000-01-06 18:14 UTC. Accuracy ~±1 day for the phase name.
  const SYNODIC = 29.530588853, REF = Date.UTC(2000, 0, 6, 18, 14);
  function moon(date) {
    const days = (date.getTime() - REF) / 86400000;
    const age = ((days % SYNODIC) + SYNODIC) % SYNODIC;
    const frac = (1 - Math.cos(2 * Math.PI * age / SYNODIC)) / 2;
    const names = ["محاق", "هلال متزايد", "تربيع أول", "أحدب متزايد", "بدر", "أحدب متناقص", "تربيع أخير", "هلال متناقص"];
    const idx = Math.floor(((age / SYNODIC) * 8) + 0.5) % 8;
    return { age_days: age, illumination: frac, name: names[idx], waxing: age < SYNODIC / 2 };
  }

  function hourIndex(times, nowLocal) {
    const key = String(nowLocal).slice(0, 13);
    const i = (times || []).findIndex(function (t) { return String(t).slice(0, 13) === key; });
    return i;
  }

  // One honest sentence built only from today's forecast numbers.
  function summary(day) {
    if (!day) return null;
    const parts = [];
    if (isNum(day.precip_prob) && day.precip_prob >= 60) parts.push("فرصة مطر مرتفعة اليوم (" + Math.round(day.precip_prob) + "٪)");
    else if (isNum(day.precip_sum) && day.precip_sum >= 1) parts.push("أمطار متوقعة اليوم بنحو " + day.precip_sum.toFixed(1) + " ملم");
    else if (isNum(day.precip_prob) && day.precip_prob >= 30) parts.push("احتمال مطر خفيف اليوم");
    else parts.push("لا مطر يُذكر اليوم");
    if (isNum(day.wind_max) && day.wind_max >= 40) parts.push("ورياح نشطة تصل " + Math.round(day.wind_max) + " كم/س");
    if (isNum(day.tmax) && day.tmax >= 43) parts.push("وحرارة عالية جداً");
    else if (isNum(day.tmin) && day.tmin <= 3) parts.push("وبرودة شديدة ليلاً");
    return parts.join(" ") + ".";
  }

  function shape(payload, nowLocal) {
    if (!payload || !payload.current || !payload.daily || !Array.isArray(payload.daily.time)) throw new TypeError("Forecast response lacks current/daily blocks");
    const c = payload.current, d = payload.daily, h = payload.hourly || { time: [] };
    const todayKey = String(nowLocal || c.time || "").slice(0, 10);
    const days = d.time.map(function (t, i) {
      return {
        date: t, cond: condition(d.weather_code && d.weather_code[i], 1),
        tmax: num(d.temperature_2m_max && d.temperature_2m_max[i]), tmin: num(d.temperature_2m_min && d.temperature_2m_min[i]),
        precip_sum: num(d.precipitation_sum && d.precipitation_sum[i]), precip_prob: num(d.precipitation_probability_max && d.precipitation_probability_max[i]),
        wind_max: num(d.wind_speed_10m_max && d.wind_speed_10m_max[i]), wind_dir: windFrom(num(d.wind_direction_10m_dominant && d.wind_direction_10m_dominant[i])),
        sunrise: d.sunrise ? d.sunrise[i] : null, sunset: d.sunset ? d.sunset[i] : null, uv_max: num(d.uv_index_max && d.uv_index_max[i])
      };
    }).filter(function (x) { return !todayKey || String(x.date) >= todayKey; });
    const at = hourIndex(h.time, nowLocal || c.time);
    const hours = at < 0 ? [] : h.time.slice(at, at + 24).map(function (t, k) {
      const i = at + k;
      return { time: t, temp: num(h.temperature_2m && h.temperature_2m[i]), prob: num(h.precipitation_probability && h.precipitation_probability[i]), precip: num(h.precipitation && h.precipitation[i]), cond: condition(h.weather_code && h.weather_code[i], h.is_day ? h.is_day[i] : 1) };
    });
    const temps = days.map(function (x) { return [x.tmin, x.tmax]; }).flat().filter(isNum);
    return {
      time: c.time || null,
      now: {
        temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
        is_day: num(c.is_day), cond: condition(c.weather_code, num(c.is_day)), cloud: num(c.cloud_cover),
        pressure: num(c.pressure_msl), wind: num(c.wind_speed_10m), gusts: num(c.wind_gusts_10m), wind_dir: windFrom(num(c.wind_direction_10m)),
        dew: num(c.dew_point_2m), uv: num(c.uv_index), uv_cat: uvCategory(num(c.uv_index)), precip: num(c.precipitation),
        // Length of the backward-looking window for current sums, as sent by the API (seconds).
        interval_s: isNum(c.interval) && c.interval > 0 ? c.interval : null
      },
      pressure_trend: pressureTrend(h, at),
      days: days, hours: hours,
      week_range: temps.length ? { min: Math.min.apply(null, temps), max: Math.max.apply(null, temps) } : null,
      summary: summary(days[0])
    };
  }

  // ---- Dew point (separate from relative humidity) -------------------------
  // Comfort wording follows the common dew-point comfort scale used by NWS
  // forecasters; the temperature–dew-point spread signals near-saturation.
  function dewInfo(temp, dew) {
    if (!isNum(dew)) return { value: null, label: "غير متاح", spread: null, near_saturation: null };
    let label;
    if (dew < 10) label = "هواء جاف";
    else if (dew < 16) label = "مريح";
    else if (dew < 19) label = "رطب نسبياً";
    else if (dew < 22) label = "رطب";
    else label = "رطب جداً وخانق";
    const spread = isNum(temp) ? temp - dew : null;
    return { value: dew, label: label, spread: spread, near_saturation: spread === null ? null : spread <= 2.5 };
  }

  // ---- Sun position between sunrise and sunset ---------------------------
  // All times are Saudi local "YYYY-MM-DDTHH:MM" strings from the same API, so
  // they are compared on one clock. nowLocal must be the real current time,
  // not the model's hourly timestamp.
  function minutes(t) { return Date.parse(String(t).slice(0, 16) + ":00Z") / 60000; }
  function sunState(nowLocal, days) {
    const empty = { phase: null, fraction: null, next: null };
    if (!nowLocal || !Array.isArray(days) || !days.length) return empty;
    const today = String(nowLocal).slice(0, 10);
    let i = days.findIndex(function (d) { return d.date === today; });
    if (i < 0) return empty;
    const d = days[i];
    if (!d.sunrise || !d.sunset) return empty;
    const now = minutes(nowLocal), sr = minutes(d.sunrise), ss = minutes(d.sunset);
    if (!Number.isFinite(now) || !Number.isFinite(sr) || !Number.isFinite(ss) || ss <= sr) return empty;
    if (now < sr) return { phase: "before_sunrise", fraction: null, sunrise: d.sunrise, sunset: d.sunset, next: { kind: "sunrise", time: d.sunrise, day: "اليوم", in_minutes: sr - now } };
    if (now <= ss) return { phase: "day", fraction: (now - sr) / (ss - sr), sunrise: d.sunrise, sunset: d.sunset, next: { kind: "sunset", time: d.sunset, day: "اليوم", in_minutes: ss - now } };
    const tm = days[i + 1];
    const next = tm && tm.sunrise ? { kind: "sunrise", time: tm.sunrise, day: "غداً", in_minutes: minutes(tm.sunrise) - now } : null;
    return { phase: "after_sunset", fraction: null, sunrise: d.sunrise, sunset: d.sunset, next: next };
  }

  // ---- Rain: three different quantities, never mixed --------------------
  // now_mm   : current.precipitation, summed over the preceding current.interval
  //            seconds (Open-Meteo docs: 15 minutes); the label is read from the response.
  // next12   : hourly probability / amount for the coming 12 hours
  // today_mm : daily precipitation_sum = the whole calendar day 00:00–24:00
  //            (hours already past + hours still to come), not "from now".
  function rainInfo(v) {
    const hours = (v && v.hours ? v.hours : []).slice(0, 12), today = v && v.days ? v.days[0] : null;
    let maxProb = null, maxAt = null, sum = 0, haveAmt = 0, haveProb = 0;
    hours.forEach(function (h) {
      if (isNum(h.prob)) { haveProb++; if (maxProb === null || h.prob > maxProb) { maxProb = h.prob; maxAt = h.time; } }
      if (isNum(h.precip)) { haveAmt++; sum += h.precip; }
    });
    return {
      now_mm: v && v.now ? v.now.precip : null,
      now_window_min: v && v.now && isNum(v.now.interval_s) ? Math.round(v.now.interval_s / 60) : null,
      next12_max_prob: maxProb, next12_max_at: maxAt, next12_prob_hours: haveProb,
      next12_mm: haveAmt ? sum : null, next12_amount_hours: haveAmt, hours: hours.length,
      today_mm: today ? today.precip_sum : null, today_prob_max: today ? today.precip_prob : null
    };
  }

  // ---- Advice built from the coming hours (rain first) --------------------
  function hhmm(t) { return t ? String(t).slice(11, 16) : ""; }
  function advice(v) {
    const r = rainInfo(v), parts = [];
    if (!r.hours) return { text: "لا تتوفر توقعات ساعية للساعات القادمة؛ لا يمكن تقديم توصية.", level: "unknown" };
    let level;
    if (r.next12_max_prob === null && r.next12_mm === null) {
      parts.push("احتمال المطر غير متاح للساعات القادمة؛ لا تُبنَ الخطط على غيابه.");
      level = "unknown";
    } else if ((r.next12_max_prob !== null && r.next12_max_prob >= 60) || (r.next12_mm !== null && r.next12_mm >= 1)) {
      parts.push("مطر محتمل خلال الساعات الـ12 القادمة" + (r.next12_max_prob !== null ? " (أعلى احتمال " + Math.round(r.next12_max_prob) + "٪ قرابة " + hhmm(r.next12_max_at) + ")" : "") + (r.next12_mm !== null && r.next12_mm >= 0.1 ? " بمجموع متوقع نحو " + r.next12_mm.toFixed(1) + " ملم" : "") + "؛ أجّل الأعمال الخارجية التي يفسدها المطر.");
      level = "rain";
    } else if (r.next12_max_prob !== null && r.next12_max_prob >= 30) {
      parts.push("احتمال مطر متوسط خلال الساعات الـ12 القادمة (" + Math.round(r.next12_max_prob) + "٪ قرابة " + hhmm(r.next12_max_at) + ")؛ تابع التحديثات قبل الأنشطة الخارجية.");
      level = "possible";
    } else if (r.next12_max_prob !== null && r.next12_max_prob >= 10) {
      parts.push("احتمال مطر ضعيف خلال الساعات الـ12 القادمة (أعلى " + Math.round(r.next12_max_prob) + "٪ قرابة " + hhmm(r.next12_max_at) + ").");
      level = "low";
    } else {
      parts.push("لا مطر متوقع خلال الساعات الـ12 القادمة" + (r.next12_max_prob !== null ? " (أعلى احتمال " + Math.round(r.next12_max_prob) + "٪)" : "") + ".");
      level = "dry";
    }
    if (r.next12_prob_hours && r.next12_prob_hours < r.hours) parts.push("بيانات الاحتمال ناقصة لبعض الساعات.");
    const today = v.days && v.days[0];
    if (today && isNum(today.wind_max) && today.wind_max >= 40) parts.push("رياح نشطة اليوم تصل " + Math.round(today.wind_max) + " كم/س.");
    if (today && isNum(today.tmax) && today.tmax >= 43) parts.push("حرارة عالية جداً اليوم.");
    else if (today && isNum(today.tmin) && today.tmin <= 3) parts.push("برودة شديدة ليلاً.");
    return { text: parts.join(" "), level: level };
  }

  // ---- Feels-like versus air temperature ----------------------------------
  function feelsInfo(temp, feels) {
    if (!isNum(feels)) return { value: null, diff: null, label: "غير متاح" };
    if (!isNum(temp)) return { value: feels, diff: null, label: "" };
    const diff = feels - temp, a = Math.round(Math.abs(diff));
    let label;
    if (Math.abs(diff) < 1) label = "قريب من الحرارة الفعلية";
    else if (diff < 0) label = "أبرد من الحرارة الفعلية بـ" + a + "°";
    else label = "أدفأ من الحرارة الفعلية بـ" + a + "°";
    return { value: feels, diff: diff, label: label };
  }

  // ---- Hour strip labels: chronological, with a day marker at each new date --
  const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  function hourLabels(hours, nowLocal) {
    const today = String(nowLocal || "").slice(0, 10), nowHour = String(nowLocal || "").slice(0, 13);
    let prevDate = today;
    return (hours || []).map(function (h, i) {
      const t = String(h.time), date = t.slice(0, 10);
      let day = null;
      if (date !== prevDate) {
        const dd = Date.parse(date + "T00:00:00Z"), td = Date.parse(today + "T00:00:00Z");
        day = Number.isFinite(dd) && Number.isFinite(td) && (dd - td) === 86400000 ? "غداً" : (Number.isFinite(dd) ? WEEKDAYS[new Date(dd).getUTCDay()] : date);
      }
      prevDate = date;
      return { time: t, label: i === 0 && t.slice(0, 13) === nowHour ? "الآن" : t.slice(11, 16), day: day };
    });
  }

  return { feelsInfo, hourLabels, dewInfo, sunState, rainInfo, advice, CURRENT, DAILY, HOURLY, buildUrl, condition, windFrom, uvCategory, pressureTrend, moon, hourIndex, summary, shape };
});
