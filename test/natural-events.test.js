const test = require("node:test");
const assert = require("node:assert/strict");
const NE = require("../src/services/hazards/natural-events.js");

test("USGS url: regional box, start date and magnitude floor", () => {
  const u = new URL(NE.quakeUrl({ days: 7, minMagnitude: 3, now: "2026-11-30T00:00:00Z" }));
  assert.equal(u.hostname, "earthquake.usgs.gov");
  assert.equal(u.searchParams.get("format"), "geojson");
  assert.equal(u.searchParams.get("starttime"), "2026-11-23");
  assert.equal(u.searchParams.get("minmagnitude"), "3");
  assert.equal(u.searchParams.get("minlatitude"), String(NE.REGION.south));
});

test("EONET url uses upper-left then lower-right bbox order", () => {
  const u = new URL(NE.eonetUrl({ days: 30 }));
  assert.equal(u.searchParams.get("bbox"), [NE.REGION.west, NE.REGION.north, NE.REGION.east, NE.REGION.south].join(","));
});

test("magnitude classes", () => {
  assert.equal(NE.magClass(2.9).id, "micro");
  assert.equal(NE.magClass(4.5).id, "light");
  assert.equal(NE.magClass(6).id, "strong");
  assert.equal(NE.magClass(8.1).id, "great");
  assert.equal(NE.magClass(null), null);
});

test("normalizeQuakes keeps valid features and real fields only", () => {
  const q = NE.normalizeQuakes({ features: [
    { id: "us1", properties: { mag: 4.2, place: "Red Sea", time: 1764400000000, tsunami: 0, url: "https://earthquake.usgs.gov/x" }, geometry: { coordinates: [38.5, 20.1, 10] } },
    { id: "bad", properties: { mag: 3 }, geometry: { coordinates: [] } }
  ] });
  assert.equal(q.length, 1);
  assert.equal(q[0].mag_class.id, "light");
  assert.equal(q[0].depth_km, 10);
  assert.equal(q[0].felt, null);
  assert.equal(q[0].tsunami, false);
  assert.throws(() => NE.normalizeQuakes({}), TypeError);
});

test("normalizeEonet takes the latest geometry, polygon centroids and category metadata", () => {
  const e = NE.normalizeEonet({ events: [
    { id: "E1", title: "Dust storm over Rub al Khali", categories: [{ id: "dustHaze" }], sources: [{ id: "EO", url: "https://x" }],
      geometry: [{ date: "2026-11-29T00:00:00Z", type: "Point", coordinates: [50, 20] }, { date: "2026-11-28T00:00:00Z", type: "Point", coordinates: [48, 21] }] },
    { id: "E2", title: "Fire", categories: [{ id: "wildfires" }], geometry: [{ date: "2026-11-20T00:00:00Z", type: "Polygon", coordinates: [[[40, 20], [42, 20], [42, 22], [40, 22]]] }] },
    { id: "E3", title: "No geometry", categories: [{ id: "floods" }], geometry: [] }
  ] });
  assert.equal(e.length, 2);
  assert.equal(e[0].lon, 50);
  assert.equal(e[0].points, 2);
  assert.equal(e[0].category_label, "غبار وعوالق");
  assert.deepEqual([e[1].lon, e[1].lat], [41, 21]);
  assert.throws(() => NE.normalizeEonet({}), TypeError);
});

test("distance between Abha and Riyadh is about 860 km", () => {
  const d = NE.distanceKm({ lat: 18.2164, lon: 42.5053 }, { lat: 24.7136, lon: 46.6753 });
  assert.ok(d > 820 && d < 900, String(d));
});
