// Opt-in device location ("موقعي الحالي") for the sky guide and the moon camera.
// The browser asks the user for permission; nothing is requested without a tap.
// Coordinates are rounded to 1 decimal (about 11 km) before they leave this module,
// so only the rounded point reaches the forecast APIs. Coordinates are never stored:
// pages may remember only that "here" was the chosen option.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MyLocation = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const KEY = "here";
  const NAME = "موقعي الحالي";

  function round1(v) { return Math.round(Number(v) * 10) / 10; }

  function place(lat, lon) {
    const a = round1(lat), b = round1(lon);
    if (!isFinite(a) || !isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
    return { id: KEY, name: NAME, lat: a, lon: b, approximate: true };
  }

  // Great-circle distance in km.
  function distanceKm(a, b) {
    const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Nearest registered place, for a human label only ("قرب أبها · 12 كم").
  function nearest(point, places) {
    let best = null;
    Object.keys(places || {}).forEach(function (k) {
      const p = places[k];
      if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return;
      const d = distanceKm(point, p);
      if (!best || d < best.km) best = { key: k, name: p.name, km: d };
    });
    return best;
  }

  function label(point, places) {
    const n = nearest(point, places);
    const coords = point.lat.toFixed(1) + "°، " + point.lon.toFixed(1) + "°";
    if (!n) return NAME + " (" + coords + ")";
    // The point is rounded to 0.1° (≈ 11 km), so distances under ~15 km are not meaningful.
    return NAME + " · " + (n.km < 15 ? "في منطقة " + n.name : "على بعد نحو " + Math.round(n.km / 5) * 5 + " كم من " + n.name) + " · " + coords + " (تقريبي)";
  }

  function errorText(err) {
    const code = err && err.code;
    if (code === 1) {
      const ios = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent || "");
      return ios
        ? "لم يُسمح بالوصول إلى الموقع. في الآيفون: الإعدادات ← الخصوصية والأمان ← خدمات الموقع ← مواقع Safari ← «أثناء استخدام التطبيق»، وإن رفضت سابقاً لهذا الموقع فاضغط «ᴀA» في شريط العنوان ← إعدادات موقع الويب ← الموقع ← «سماح». أو اختر مدينة من القائمة."
        : "لم تسمح بالوصول إلى الموقع. فعّله من إعدادات المتصفح أو اختر مدينة من القائمة.";
    }
    if (code === 3) return "انتهت مهلة تحديد الموقع. حاول مجدداً أو اختر مدينة من القائمة.";
    if (code === "unsupported") return "المتصفح لا يدعم تحديد الموقع. اختر مدينة من القائمة.";
    if (code === "insecure") return "تحديد الموقع يتطلب اتصالاً آمناً (https). اختر مدينة من القائمة.";
    return "تعذّر تحديد الموقع الحالي. اختر مدينة من القائمة.";
  }

  // Resolves to a rounded place; rejects with {code, message}. `nav` is injectable for tests.
  function request(nav, opts) {
    nav = nav || (typeof navigator !== "undefined" ? navigator : null);
    return new Promise(function (resolve, reject) {
      const fail = function (e) { reject({ code: e && e.code, message: errorText(e) }); };
      if (typeof window !== "undefined" && window.isSecureContext === false) return fail({ code: "insecure" });
      if (!nav || !nav.geolocation) return fail({ code: "unsupported" });
      nav.geolocation.getCurrentPosition(function (pos) {
        const p = place(pos.coords.latitude, pos.coords.longitude);
        if (!p) return fail({ code: "invalid" });
        // The device's own accuracy estimate (metres), for display; the coordinates stay rounded.
        if (isFinite(pos.coords.accuracy)) p.gps_accuracy_m = Math.round(pos.coords.accuracy);
        resolve(p);
        // High accuracy and a reading at most 1 minute old: a stale or Wi-Fi/cell fix can be kilometres off.
      }, fail, Object.assign({ enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }, opts || {}));
    });
  }

  return { KEY, NAME, round1, place, distanceKm, nearest, label, errorText, request };
});
