// Darker places near the user, from NASA's Black Marble 2016 night-lights composite (VIIRS, served by
// NASA GIBS as map tiles). Sky glow at a point comes mostly from lights tens of km away, so each candidate
// gets a glow index Σ light(q) · d(p,q)^−2.5 (Walker's law) over lights within `radiusKm`.
// The index is RELATIVE (map-image brightness, not calibrated radiance) and the data are from 2016:
// it ranks places, it does not give a Bortle class, and it knows nothing about roads, safety or land access.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DarkSites = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const LAYER = "BlackMarble_2016", ZOOM = 8;
  const TILE_URL = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/" + LAYER + "/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg";
  const D2R = Math.PI / 180;

  function tileOf(lat, lon, z) {
    const n = Math.pow(2, z), x = (lon + 180) / 360 * n, s = Math.sin(lat * D2R), y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    return { x: x, y: y };
  }
  function tileUrl(x, y) { return TILE_URL.replace("{z}", ZOOM).replace("{x}", x).replace("{y}", y); }
  // Tiles needed to cover a box around a point.
  function tilesAround(lat, lon, km) {
    const dLat = km / 111, dLon = km / (111 * Math.cos(lat * D2R)), a = tileOf(lat + dLat, lon - dLon, ZOOM), b = tileOf(lat - dLat, lon + dLon, ZOOM), out = [];
    for (let x = Math.floor(a.x); x <= Math.floor(b.x); x++) for (let y = Math.floor(a.y); y <= Math.floor(b.y); y++) out.push({ x: x, y: y, url: tileUrl(x, y) });
    return out;
  }
  function km(a, b) { const r = D2R, c = Math.sin(a.lat * r) * Math.sin(b.lat * r) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.cos((a.lon - b.lon) * r); return 6371 * Math.acos(Math.min(1, c)); }
  function bearing(a, b) { const r = D2R, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r), x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r); return (Math.atan2(y, x) / D2R + 360) % 360; }

  // light(lat, lon) → 0…1 (sampled from the tiles by the page). Grid of lights every `stepKm`.
  function lightGrid(center, radiusKm, stepKm, light) {
    const out = [], dLat = stepKm / 111;
    for (let la = center.lat - radiusKm / 111; la <= center.lat + radiusKm / 111; la += dLat) {
      const dLon = stepKm / (111 * Math.cos(la * D2R));
      for (let lo = center.lon - radiusKm / (111 * Math.cos(la * D2R)); lo <= center.lon + radiusKm / (111 * Math.cos(la * D2R)); lo += dLon) {
        const p = { lat: la, lon: lo }; if (km(center, p) > radiusKm) continue;
        const v = light(la, lo); if (v === null || v === undefined) continue; p.light = v; out.push(p);
      }
    }
    return out;
  }
  // Local planar km coordinates around a centre (accurate to < 1 % within a few hundred km).
  function planar(center) { const kx = 111.32 * Math.cos(center.lat * D2R), ky = 110.57; return function (p) { return { x: (p.lon - center.lon) * kx, y: (p.lat - center.lat) * ky }; }; }
  // Walker's law glow index at p from all grid lights (lights within 1 km use d = 1 km).
  function glow(p, lights, reachKm, toXY) {
    toXY = toXY || planar(p); const a = toXY(p), r2 = reachKm * reachKm; let g = 0;
    for (let i = 0; i < lights.length; i++) { const q = lights[i]; if (!q.light) continue; const b = q._xy || toXY(q), dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy; if (d2 > r2) continue; g += q.light * Math.pow(Math.max(1, d2), -1.25); }
    return g;
  }
  // Candidate darker places within `searchKm`, at least `minKm` away, ranked by glow; spread out by `spacingKm`.
  function rank(center, lights, opts) {
    opts = opts || {};
    const searchKm = opts.searchKm || 120, minKm = opts.minKm || 15, reach = opts.reachKm || 60, spacing = opts.spacingKm || 25, stepKm = opts.candidateStepKm || 8;
    const toXY = planar(center); lights.forEach(function (q) { q._xy = toXY(q); });
    const here = glow(center, lights, reach, toXY), cands = [];
    lightGrid(center, searchKm, stepKm, function () { return 0; }).forEach(function (p) {
      const d = km(center, p); if (d < minKm) return;
      cands.push({ lat: p.lat, lon: p.lon, km: d, bearing: bearing(center, p), glow: glow(p, lights, reach, toXY) });
    });
    // Prefer the NEAREST places that are dark enough (glow ≤ `darkRatio` of the user's), then the darkest rest.
    const ratio = opts.darkRatio || 0.1;
    cands.forEach(function (c) { c.dark_enough = here > 0 ? c.glow <= ratio * here : true; });
    cands.sort(function (a, b) { return (b.dark_enough - a.dark_enough) || (a.dark_enough ? a.km - b.km : a.glow - b.glow); });
    const picked = [];
    cands.forEach(function (c) { if (picked.length < (opts.count || 5) && picked.every(function (p) { return km(p, c) >= spacing; })) picked.push(c); });
    picked.forEach(function (p) { p.relative = here > 0 ? p.glow / here : null; });
    return { here: here, places: picked };
  }

  return { LAYER, ZOOM, TILE_URL, tileOf, tileUrl, tilesAround, km, bearing, planar, lightGrid, glow, rank };
});
