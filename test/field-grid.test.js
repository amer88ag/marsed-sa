const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const FG = require("../src/services/weather/field-grid.js");

const boundary = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/geo/saudi_boundary.geojson"), "utf8"));
const geom = (boundary.features ? boundary.features[0].geometry : boundary.geometry || boundary);

test("grid keeps only points inside the Saudi outline", () => {
  const pts = FG.grid(1.5, geom);
  assert.ok(pts.length > 60 && pts.length < 140, "count " + pts.length);
  assert.ok(pts.every(p => FG.pointInGeometry(p.lon, p.lat, geom)));
  assert.equal(FG.pointInGeometry(32.5, 30.0, geom), false); // Sinai, Egypt
  assert.equal(FG.pointInGeometry(46.7, 24.7, geom), true);  // Riyadh
  assert.throws(() => FG.grid(0, geom), RangeError);
});

test("batches respect the per-request limit and urls list every point", () => {
  const pts = FG.grid(1.5, geom), b = FG.batches(pts);
  assert.ok(b.every(x => x.length <= FG.BATCH));
  assert.equal(b.flat().length, pts.length);
  const u = new URL(FG.buildUrl(b[0], 2));
  assert.equal(u.searchParams.get("latitude").split(",").length, b[0].length);
  assert.match(u.searchParams.get("hourly"), /wind_direction_10m/);
});

test("normalizeBatch accepts arrays and single objects, rejects a count mismatch", () => {
  const pts = [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }];
  const loc = r => ({ hourly: { time: ["t0", "t1"], precipitation: [r, null], temperature_2m: [20, 21] } });
  const cells = FG.normalizeBatch([loc(0.4), { hourly: { time: ["t0"], precipitation: [null] } }], pts);
  assert.equal(cells[0].available, true);
  assert.deepEqual(cells[0].series.precipitation, [0.4, null]);
  assert.equal(cells[1].available, false);
  assert.equal(FG.normalizeBatch(loc(1), [pts[0]]).length, 1);
  assert.throws(() => FG.normalizeBatch([loc(1)], pts), TypeError);
});

test("colour scales: dry cells are not drawn, values map to ramp steps", () => {
  assert.equal(FG.color("precipitation", 0), null);
  assert.equal(FG.color("precipitation", 0.05), null);
  assert.equal(FG.color("precipitation", 3), "#2e86c1");
  assert.equal(FG.color("temperature_2m", 45), "#7a1f3d");
  assert.equal(FG.color("temperature_2m", null), null);
  assert.equal(FG.color("unknown", 1), null);
});
