const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../src/services/hydrology/grid.js");

test("D8 selects the steepest downhill neighbour with ESRI direction codes", () => {
  const dem = [
    [10, 10, 10],
    [10, 9, 10],
    [10, 8, 8]
  ];
  const out = H.flowDirections(dem, { cellSizeX: 90, cellSizeY: 90 });
  assert.equal(out.directions[1][1].direction, 4);
  assert.deepEqual(out.directions[1][1].receiver, { row: 2, col: 1 });
});

test("flow accumulation counts each upstream cell once and includes itself", () => {
  const dem = [
    [9, 8, 7],
    [10, 9, 6],
    [11, 10, 5]
  ];
  const out = H.flowAccumulation(dem);
  assert.equal(out.processed_cells, 9);
  assert.equal(out.accumulation[2][2], 9);
});

test("NoData cells stay null and do not contribute to accumulation", () => {
  const dem = [
    [9, null, 7],
    [8, 6, 5],
    [7, 5, 4]
  ];
  const out = H.flowAccumulation(dem);
  assert.equal(out.accumulation[0][1], null);
  assert.equal(out.processed_cells, 8);
  assert.ok(out.accumulation[2][2] <= 8);
});

test("flat cells and enclosed sinks are reported without inventing a flow direction", () => {
  const flat = H.flowDirections([[5, 5], [5, 5]]);
  assert.equal(flat.directions[0][0].status, "sink_or_flat");
  const pit = [[9, 9, 9], [9, 1, 9], [9, 9, 9]];
  const found = H.sinks(pit);
  assert.ok(found.some(x => x.row === 1 && x.col === 1 && x.status === "sink_or_flat" && !x.edge));
});

test("downstream trace terminates at a sink and returns elevations", () => {
  const dem = [
    [9, 8, 7],
    [8, 7, 6],
    [7, 6, 5]
  ];
  const result = H.traceDownstream(dem, { row: 0, col: 0 });
  assert.deepEqual(result.path.map(x => [x.row, x.col]), [[0,0],[1,1],[2,2]]);
  assert.equal(result.terminal_status, "sink_or_flat");
});

test("rejects ragged, invalid, or impossible grids and invalid cell sizes", () => {
  assert.throws(() => H.flowDirections([[1, 2], [3]]), /equal lengths/);
  assert.throws(() => H.flowDirections([[1, Infinity], [2, 3]]), /finite metres/);
  assert.throws(() => H.flowDirections([[1, 2], [3, 4]], { cellSizeX: 0 }), /positive finite/);
  assert.throws(() => H.traceDownstream([[1, 2], [3, 4]], { row: 8, col: 0 }), /outside/);
  assert.throws(() => H.traceDownstream([[1, null], [3, 4]], { row: 0, col: 1 }), /NoData/);
});

test("direction codes match the ESRI D8 convention", () => {
  assert.deepEqual(H.DIRECTIONS.map(d => d.code), [1,2,4,8,16,32,64,128]);
});

test("watershed returns only cells draining to the selected outlet and estimates area", () => {
  const dem = [
    [9, 8, 7],
    [10, 9, 6],
    [11, 10, 5]
  ];
  const basin = H.watershed(dem, { row: 2, col: 2 }, { cellSizeX: 100, cellSizeY: 100 });
  assert.equal(basin.cell_count, 9);
  assert.equal(basin.area_m2, 90000);
  assert.equal(basin.area_km2, 0.09);
  assert.equal(basin.mask[0][0], true);
});

test("stream mask uses a transparent contributing-cell threshold", () => {
  const dem = [
    [9, 8, 7],
    [10, 9, 6],
    [11, 10, 5]
  ];
  const result = H.streamMask(dem, 5);
  assert.equal(result.threshold_cells, 5);
  assert.equal(result.mask[2][2], true);
  assert.equal(result.mask[0][0], false);
});

test("watershed rejects NoData and out-of-grid outlets", () => {
  assert.throws(() => H.watershed([[1, 2], [3, null]], { row: 1, col: 1 }), /NoData/);
  assert.throws(() => H.watershed([[1, 2], [3, 4]], { row: 4, col: 4 }), /outside/);
});

test("Priority-Flood fills an enclosed pit to its lowest spill elevation", () => {
  const dem = [
    [5, 5, 5, 5, 5],
    [5, 4, 4, 4, 5],
    [5, 4, 1, 4, 5],
    [5, 4, 4, 4, 5],
    [5, 5, 5, 5, 5]
  ];
  const result = H.fillDepressions(dem);
  assert.equal(result.dem[2][2], 5);
  assert.equal(result.filled_cells, 9);
  assert.equal(result.max_fill_depth_m, 4);
  assert.equal(dem[2][2], 1, "input DEM must not be mutated");
});

test("Priority-Flood preserves NoData and treats its edge as an outlet", () => {
  const dem = [
    [9, 9, 9, 9, 9],
    [9, 2, 2, 2, 9],
    [9, 2, 1, 2, null],
    [9, 2, 2, 2, 9],
    [9, 9, 9, 9, 9]
  ];
  const result = H.fillDepressions(dem);
  assert.equal(result.dem[2][4], null);
  assert.equal(result.dem[2][2], 2, "pit is filled to the adjacent NoData spill level");
  assert.equal(result.valid_cells, 24);
});

test("Priority-Flood handles multiple valid components separated by NoData", () => {
  const dem = [
    [8, 8, null, 8, 8],
    [8, 1, null, 8, 2],
    [8, 8, null, 8, 8]
  ];
  const result = H.fillDepressions(dem);
  assert.equal(result.dem[1][1], 1);
  assert.equal(result.dem[1][4], 2);
  assert.equal(result.valid_cells, 12);
});

test("D8 compares slopes using independent east-west and north-south cell dimensions", () => {
  const dem = [
    [10, 10, 10],
    [10, 10, 9],
    [10, 8, 10]
  ];
  const out = H.flowDirections(dem, { cellSizeX: 200, cellSizeY: 50 });
  // South drops 2 m over 50 m (0.04); east drops 1 m over 200 m (0.005).
  assert.equal(out.directions[1][1].direction, 4);
  assert.deepEqual(out.directions[1][1].receiver, { row: 2, col: 1 });
});

test("D8 diagonal distance uses both cell dimensions", () => {
  const dem = [
    [10, 10, 10],
    [10, 10, 10],
    [10, 10, 8]
  ];
  const out = H.flowDirections(dem, { cellSizeX: 120, cellSizeY: 50 });
  assert.equal(out.directions[1][1].direction, 2);
  assert.ok(Math.abs(out.directions[1][1].slope - 2 / Math.hypot(120, 50)) < 1e-12);
});
