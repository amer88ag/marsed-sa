// Weather field grid for map layers (research stage).
// A regular lat/lon grid over the Kingdom is requested from the Open-Meteo
// Forecast API in a few multi-location batches; each grid point carries the
// model's hourly rain, wind, cloud and temperature. The map shows model
// output at the grid spacing — it is not radar and not a station network.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.FieldGrid = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VARS = Object.freeze(["precipitation", "wind_speed_10m", "wind_direction_10m", "cloud_cover", "temperature_2m"]);
  const KSA_BOX = Object.freeze({ south: 16.0, north: 32.5, west: 34.5, east: 56.0 });
  const BATCH = 60; // locations per request, keeps URLs well under common length limits

  function isNum(v) { return typeof v === "number" && Number.isFinite(v); }

  function pointInRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function pointInGeometry(lon, lat, g) {
    if (!g) return false;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    return polys.some(function (p) { return pointInRing(lon, lat, p[0]) && !p.slice(1).some(function (h) { return pointInRing(lon, lat, h); }); });
  }

  // Grid points inside `geometry` (GeoJSON Polygon/MultiPolygon) at `step` degrees.
  function grid(step, geometry, box) {
    const b = box || KSA_BOX, s = step === undefined ? 1.5 : step, pts = [];
    if (!(s > 0)) throw new RangeError("step must be positive");
    for (let lat = b.south + s / 2; lat < b.north; lat += s)
      for (let lon = b.west + s / 2; lon < b.east; lon += s)
        if (!geometry || pointInGeometry(lon, lat, geometry)) pts.push({ lat: +lat.toFixed(3), lon: +lon.toFixed(3) });
    return pts;
  }

  function batches(points) {
    const out = [];
    for (let i = 0; i < points.length; i += BATCH) out.push(points.slice(i, i + BATCH));
    return out;
  }

  function buildUrl(points, days) {
    if (!points.length) throw new RangeError("no points");
    const q = new URLSearchParams({
      latitude: points.map(function (p) { return p.lat; }).join(","),
      longitude: points.map(function (p) { return p.lon; }).join(","),
      hourly: VARS.join(","), forecast_days: String(Math.min(3, Math.max(1, days || 2))), timezone: "Asia/Riyadh"
    });
    return "https://api.open-meteo.com/v1/forecast?" + q.toString();
  }

  // One batch response (array for several locations, object for one) → cells.
  function normalizeBatch(payload, points) {
    const list = Array.isArray(payload) ? payload : [payload];
    if (list.length !== points.length) throw new TypeError("response has " + list.length + " locations, expected " + points.length);
    return list.map(function (loc, i) {
      const h = loc && loc.hourly;
      const cell = { lat: points[i].lat, lon: points[i].lon, times: h && Array.isArray(h.time) ? h.time : [], series: {}, available: false };
      VARS.forEach(function (v) {
        const raw = h && Array.isArray(h[v]) ? h[v] : [];
        cell.series[v] = cell.times.map(function (_, k) { const x = raw[k]; if (isNum(x)) { cell.available = true; return x; } return null; });
      });
      return cell;
    });
  }

  // Colour scales (sequential, colour-blind-safe-ish ramps); value → hex or null.
  const SCALES = Object.freeze({
    precipitation: { stops: [0.1, 0.5, 1, 2.5, 5, 10], colors: ["#d6eaf8", "#a9cce3", "#5dade2", "#2e86c1", "#1b4f72", "#6c3483"], unit: "ملم/ساعة" },
    cloud_cover: { stops: [10, 30, 50, 70, 90], colors: ["#f4f6f7", "#d5dbdb", "#aab7b8", "#7f8c8d", "#566573"], unit: "٪" },
    temperature_2m: { stops: [0, 10, 18, 25, 32, 38, 44], colors: ["#2e4057", "#3b8ea5", "#7fb7be", "#f5d491", "#f19953", "#d1495b", "#7a1f3d"], unit: "°م" },
    wind_speed_10m: { stops: [10, 20, 30, 40, 55], colors: ["#e8f8f5", "#a3e4d7", "#48c9b0", "#17a589", "#0e6655"], unit: "كم/س" }
  });
  function color(variable, v) {
    const s = SCALES[variable];
    if (!s || !isNum(v)) return null;
    if (variable === "precipitation" && v < s.stops[0]) return null; // dry: draw nothing
    let c = s.colors[0];
    for (let i = 0; i < s.stops.length; i++) if (v >= s.stops[i]) c = s.colors[i];
    return c;
  }

  // Legend rows that match color() exactly: colour i covers [stops[i], stops[i+1]);
  // the first colour also covers everything below stops[1], except rain, where
  // values under the first stop are not drawn at all.
  function legend(variable) {
    const s = SCALES[variable];
    if (!s) return [];
    return s.colors.map(function (c, i) {
      const lo = s.stops[i], hi = s.stops[i + 1];
      let label;
      if (hi === undefined) label = lo + "+";
      else if (i === 0 && variable !== "precipitation") label = "أقل من " + hi;
      else label = lo + "–" + hi;
      return { color: c, label: label };
    });
  }

  return { VARS, KSA_BOX, BATCH, SCALES, pointInGeometry, grid, batches, buildUrl, normalizeBatch, color, legend };
});
