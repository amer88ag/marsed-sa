// Moon photo log: photos and their metadata kept on the device only (IndexedDB). Nothing is uploaded.
// The pure helpers (record, trend, comparison, share text) are separated so they can be tested in Node.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MoonPhotoLog = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const DB = "marsed-moon", STORE = "photos";

  // Metadata saved with a photo. Location only when the user allowed it (already rounded by MyLocation).
  function record(opts) {
    const i = opts.info;
    return {
      id: opts.id || ("m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)),
      taken_at: opts.takenAt.toISOString(),
      location: opts.location ? { lat: opts.location.lat, lon: opts.location.lon, name: opts.location.name || null, approximate: !!opts.location.approximate } : null,
      image: { width: opts.width, height: opts.height, type: opts.type || "image/jpeg", source: opts.source, bytes: opts.bytes || null },
      camera: opts.camera || null,
      moon: { phase_ar: i.phase_ar, phase_deg: round(i.phase_deg, 2), illumination: round(i.illumination, 4), age_days: round(i.age_days, 2),
        dist_km: Math.round(i.dist_km), diam_arcmin: round(i.diam_deg * 60, 2), alt: round(i.alt, 2), az: round(i.az, 2) },
      computed_for_location: !!opts.location,
      analysis: null,
      kind: "original_photo",
    };
  }
  function round(x, n) { return x === null || x === undefined || !isFinite(x) ? null : Math.round(x * Math.pow(10, n)) / Math.pow(10, n); }

  // Chronological table for the phase / apparent size / position trend.
  function trend(records) {
    return records.slice().sort(function (a, b) { return a.taken_at < b.taken_at ? -1 : 1; }).map(function (r) {
      return { id: r.id, taken_at: r.taken_at, phase_ar: r.moon.phase_ar, illumination: r.moon.illumination, diam_arcmin: r.moon.diam_arcmin, dist_km: r.moon.dist_km, alt: r.moon.alt, az: r.moon.az };
    });
  }

  // Differences between two photos (b relative to a).
  function compare(a, b) {
    const days = (Date.parse(b.taken_at) - Date.parse(a.taken_at)) / 86400000;
    return {
      days: days, d_illumination: b.moon.illumination - a.moon.illumination,
      d_diam_arcmin: b.moon.diam_arcmin - a.moon.diam_arcmin, d_diam_pct: (b.moon.diam_arcmin / a.moon.diam_arcmin - 1) * 100,
      d_dist_km: b.moon.dist_km - a.moon.dist_km,
    };
  }

  function shareText(r) {
    const m = r.moon, d = new Date(r.taken_at);
    return "صورة للقمر — " + d.toLocaleString("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short" }) +
      "\nالطور: " + m.phase_ar + " · الإضاءة " + Math.round(m.illumination * 100) + "٪ · العمر " + (m.age_days === null ? "—" : m.age_days.toFixed(1)) + " يوم" +
      "\nالمسافة ≈ " + m.dist_km.toLocaleString("en") + " كم · القطر الظاهري " + m.diam_arcmin.toFixed(1) + "′" +
      (r.location ? "\nالارتفاع " + m.alt.toFixed(0) + "° والسمت " + m.az.toFixed(0) + "° من موقع التصوير" : "\n(بلا موقع: الارتفاع والسمت محسوبان لموقع افتراضي)") +
      "\nمحسوب بـ Astronomy Engine — مرصد السعودية";
  }

  // ---------- IndexedDB (browser only) ----------
  function open() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB غير متاح"));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" }); };
      req.onsuccess = function () { resolve(req.result); }; req.onerror = function () { reject(req.error); };
    });
  }
  function tx(mode, fn) {
    return open().then(function (db) { return new Promise(function (resolve, reject) { const t = db.transaction(STORE, mode), s = t.objectStore(STORE), r = fn(s); t.oncomplete = function () { resolve(r && r.result !== undefined ? r.result : undefined); }; t.onerror = function () { reject(t.error); }; }); });
  }
  function put(rec) { return tx("readwrite", function (s) { return s.put(rec); }); }
  function list() { return tx("readonly", function (s) { return s.getAll(); }); }
  function remove(id) { return tx("readwrite", function (s) { return s.delete(id); }); }

  return { record, trend, compare, shareText, put, list, remove };
});
