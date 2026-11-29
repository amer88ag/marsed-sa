// Natural events around the Kingdom (research stage).
// Earthquakes: USGS FDSN event service (U.S. public domain, no key).
// Dust, fires, storms, floods: NASA EONET v3 (NASA open data, no key).
// Only what the sources publish is shown; nothing is inferred or simulated.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NaturalEvents = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Arabian Peninsula, Red Sea, Gulf and southern Iran / Zagros.
  const REGION = Object.freeze({ south: 10, north: 36, west: 32, east: 62 });

  const EONET_CATEGORIES = Object.freeze({
    dustHaze: { label: "غبار وعوالق", icon: "🌫", color: "#d8a75b" },
    wildfires: { label: "حرائق", icon: "🔥", color: "#ef6a4a" },
    severeStorms: { label: "عواصف شديدة", icon: "🌀", color: "#8fb6ff" },
    floods: { label: "فيضانات", icon: "🌊", color: "#4ec3e0" },
    volcanoes: { label: "براكين", icon: "🌋", color: "#d0574a" },
    drought: { label: "جفاف", icon: "☀", color: "#e0c07a" },
    landslides: { label: "انزلاقات أرضية", icon: "⛰", color: "#b49a7a" },
    earthquakes: { label: "زلازل", icon: "〰", color: "#f0a35b" },
    tempExtremes: { label: "حرارة أو برودة شديدة", icon: "🌡", color: "#f06a8a" }
  });

  // Descriptive magnitude classes commonly used by USGS / seismology references.
  function magClass(m) {
    if (typeof m !== "number" || !Number.isFinite(m)) return null;
    if (m < 3) return { id: "micro", label: "ضعيف جداً" };
    if (m < 4) return { id: "minor", label: "ضعيف" };
    if (m < 5) return { id: "light", label: "خفيف" };
    if (m < 6) return { id: "moderate", label: "متوسط" };
    if (m < 7) return { id: "strong", label: "قوي" };
    if (m < 8) return { id: "major", label: "كبير" };
    return { id: "great", label: "هائل" };
  }

  function iso(d) { return new Date(d).toISOString().slice(0, 10); }

  function quakeUrl(opts) {
    const o = opts || {}, days = Math.min(90, Math.max(1, o.days || 30)), now = o.now ? new Date(o.now) : new Date(), r = o.region || REGION;
    const q = new URLSearchParams({
      format: "geojson", orderby: "time", limit: "300",
      starttime: iso(now.getTime() - days * 86400000),
      minmagnitude: String(o.minMagnitude === undefined ? 2.5 : o.minMagnitude),
      minlatitude: String(r.south), maxlatitude: String(r.north), minlongitude: String(r.west), maxlongitude: String(r.east)
    });
    return "https://earthquake.usgs.gov/fdsnws/event/1/query?" + q.toString();
  }

  function eonetUrl(opts) {
    const o = opts || {}, days = Math.min(365, Math.max(1, o.days || 30)), r = o.region || REGION;
    // EONET bbox: upper-left lon,lat then lower-right lon,lat.
    const q = new URLSearchParams({ days: String(days), bbox: [r.west, r.north, r.east, r.south].join(",") });
    return "https://eonet.gsfc.nasa.gov/api/v3/events?" + q.toString();
  }

  function isNum(v) { return typeof v === "number" && Number.isFinite(v); }

  function normalizeQuakes(geojson) {
    if (!geojson || !Array.isArray(geojson.features)) throw new TypeError("USGS response has no features array");
    return geojson.features.map(function (f) {
      const p = f.properties || {}, c = f.geometry && Array.isArray(f.geometry.coordinates) ? f.geometry.coordinates : [];
      if (!isNum(c[0]) || !isNum(c[1])) return null;
      return {
        kind: "quake", id: f.id || p.code || null, mag: isNum(p.mag) ? p.mag : null, mag_class: magClass(p.mag),
        place: typeof p.place === "string" ? p.place : null, time: isNum(p.time) ? p.time : null,
        lon: c[0], lat: c[1], depth_km: isNum(c[2]) ? c[2] : null,
        felt: isNum(p.felt) ? p.felt : null, tsunami: p.tsunami === 1, alert: p.alert || null,
        status: p.status || null, url: typeof p.url === "string" ? p.url : null
      };
    }).filter(Boolean);
  }

  // Representative point of an EONET geometry: the point itself or the polygon's ring centroid.
  function pointOf(g) {
    if (!g || !Array.isArray(g.coordinates)) return null;
    if (g.type === "Point" && isNum(g.coordinates[0])) return { lon: g.coordinates[0], lat: g.coordinates[1] };
    if (g.type === "Polygon" && Array.isArray(g.coordinates[0]) && g.coordinates[0].length) {
      const ring = g.coordinates[0]; let x = 0, y = 0, n = 0;
      ring.forEach(function (p) { if (isNum(p[0]) && isNum(p[1])) { x += p[0]; y += p[1]; n++; } });
      return n ? { lon: x / n, lat: y / n } : null;
    }
    return null;
  }

  function normalizeEonet(json) {
    if (!json || !Array.isArray(json.events)) throw new TypeError("EONET response has no events array");
    return json.events.map(function (e) {
      const geoms = Array.isArray(e.geometry) ? e.geometry.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); }) : [];
      const last = geoms[geoms.length - 1], pt = pointOf(last);
      if (!pt) return null;
      const catId = e.categories && e.categories[0] ? e.categories[0].id : null;
      const meta = EONET_CATEGORIES[catId] || { label: (e.categories && e.categories[0] && e.categories[0].title) || "حدث", icon: "•", color: "#a9b8d6" };
      return {
        kind: "event", id: e.id || null, title: e.title || "", category: catId, category_label: meta.label, icon: meta.icon, color: meta.color,
        time: last && last.date ? Date.parse(last.date) : null, first_time: geoms[0] && geoms[0].date ? Date.parse(geoms[0].date) : null,
        lat: pt.lat, lon: pt.lon, points: geoms.length, closed: e.closed || null,
        magnitude: last && isNum(last.magnitudeValue) ? { value: last.magnitudeValue, unit: last.magnitudeUnit || "" } : null,
        sources: (e.sources || []).map(function (s) { return { id: s.id, url: s.url }; })
      };
    }).filter(Boolean);
  }

  // Great-circle distance in km.
  function distanceKm(a, b) {
    const R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  return { REGION, EONET_CATEGORIES, magClass, quakeUrl, eonetUrl, normalizeQuakes, normalizeEonet, pointOf, distanceKm };
});
