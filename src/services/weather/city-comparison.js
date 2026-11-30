// City comparison helpers for the dashboard (index.html, section #compare).
// Works on the batched overview already loaded for the city layer — no extra
// requests. Missing values are never treated as zero.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CityComparison = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function isNum(v) { return typeof v === "number" && Number.isFinite(v); }

  // Value used for sorting / extremes; null when the city or the field is missing.
  function value(d, mode) {
    if (!d) return null;
    const c = d.current || {}, t = d.today || {}, l = d.location || {};
    const v = mode === "temperature" ? c.temperature : mode === "max" ? t.temperature_max : mode === "min" ? t.temperature_min
      : mode === "precip" ? t.precipitation : mode === "elevation" ? l.elevation_m : null;
    return isNum(v) ? v : null;
  }

  // Registry order, or descending by the chosen field with missing values last
  // (stable: ties keep registry order).
  function order(keys, data, mode) {
    const list = keys.slice();
    if (!mode || mode === "registry") return list;
    return list.map(function (k, i) { return { k: k, i: i, v: value(data[k], mode) }; }).sort(function (a, b) {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1;
      if (b.v === null) return -1;
      return b.v - a.v || a.i - b.i;
    }).map(function (x) { return x.k; });
  }

  // Hottest / coolest now and wettest today among cities that have the value.
  function extremes(keys, data) {
    function pick(mode, dir) {
      let best = null;
      keys.forEach(function (k) {
        const v = value(data[k], mode);
        if (v === null) return;
        if (!best || (dir > 0 ? v > best.value : v < best.value)) best = { key: k, value: v };
      });
      return best;
    }
    const wet = pick("precip", 1);
    return {
      available: keys.filter(function (k) { return !!data[k]; }).length, total: keys.length,
      hottest: pick("temperature", 1), coolest: pick("temperature", -1),
      wettest: wet, any_rain: wet !== null && wet.value > 0
    };
  }

  return { value, order, extremes };
});
