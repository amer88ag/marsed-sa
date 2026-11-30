// Grid hydrology primitives (research stage).
// Input is a rectangular DEM in metres. Row 0 is north; column 0 is west.
// D8 uses strict downhill routing only. Flat cells and sinks remain unresolved;
// this module does NOT fill depressions or claim flood/flash-flood prediction.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.HydrologyGrid = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ESRI D8 direction codes. dx is column change; dy is row change.
  const DIRECTIONS = [
    { code: 1, dx: 1, dy: 0, name: "شرق" },
    { code: 2, dx: 1, dy: 1, name: "جنوب شرقي" },
    { code: 4, dx: 0, dy: 1, name: "جنوب" },
    { code: 8, dx: -1, dy: 1, name: "جنوب غربي" },
    { code: 16, dx: -1, dy: 0, name: "غرب" },
    { code: 32, dx: -1, dy: -1, name: "شمال غربي" },
    { code: 64, dx: 0, dy: -1, name: "شمال" },
    { code: 128, dx: 1, dy: -1, name: "شمال شرقي" }
  ];
  const byCode = new Map(DIRECTIONS.map(d => [d.code, d]));

  function validate(dem, options) {
    if (!Array.isArray(dem) || dem.length < 2 || !Array.isArray(dem[0]) || dem[0].length < 2) {
      throw new TypeError("DEM must be a rectangular matrix of at least 2×2 cells");
    }
    const cols = dem[0].length;
    if (!dem.every(row => Array.isArray(row) && row.length === cols)) {
      throw new TypeError("DEM rows must have equal lengths");
    }
    if (!dem.every(row => row.every(v => v === null || (typeof v === "number" && Number.isFinite(v))))) {
      throw new TypeError("DEM cells must be finite metres or null NoData");
    }
    const opts = options || {};
    const cellX = opts.cellSizeX === undefined ? 90 : opts.cellSizeX;
    const cellY = opts.cellSizeY === undefined ? 90 : opts.cellSizeY;
    if (!(Number.isFinite(cellX) && cellX > 0 && Number.isFinite(cellY) && cellY > 0)) {
      throw new RangeError("cellSizeX and cellSizeY must be positive finite metres");
    }
    return { rows: dem.length, cols, cellX, cellY };
  }

  function neighbours(dem, r, c, shape) {
    const out = [];
    for (const d of DIRECTIONS) {
      const y = r + d.dy, x = c + d.dx;
      if (y < 0 || y >= shape.rows || x < 0 || x >= shape.cols) continue;
      const z = dem[y][x];
      if (z === null) continue;
      const distance = Math.hypot(d.dx * shape.cellX, d.dy * shape.cellY);
      out.push({ ...d, row: y, col: x, elevation: z, distance });
    }
    return out;
  }

  function routeCell(dem, r, c, shape) {
    const z = dem[r][c];
    if (z === null) return { direction: null, receiver: null, slope: null, status: "nodata" };
    let best = null;
    for (const n of neighbours(dem, r, c, shape)) {
      const drop = z - n.elevation;
      if (drop <= 0) continue;
      const slope = drop / n.distance;
      if (!best || slope > best.slope) best = { ...n, slope };
    }
    if (!best) {
      const valid = neighbours(dem, r, c, shape);
      return {
        direction: null, receiver: null, slope: null,
        status: valid.length ? "sink_or_flat" : "isolated"
      };
    }
    return {
      direction: best.code,
      receiver: { row: best.row, col: best.col },
      slope: best.slope,
      status: "routed"
    };
  }

  function flowDirections(dem, options) {
    const shape = validate(dem, options);
    const directions = dem.map((row, r) => row.map((_, c) => routeCell(dem, r, c, shape)));
    return { directions, rows: shape.rows, cols: shape.cols, cellSizeX: shape.cellX, cellSizeY: shape.cellY };
  }

  // Accumulation includes the cell itself. Null cells remain null.
  // A topological queue ensures upstream contributions are counted once.
  function flowAccumulation(dem, options) {
    const flow = flowDirections(dem, options);
    const { rows, cols, directions } = flow;
    const accumulation = dem.map(row => row.map(v => v === null ? null : 1));
    const indegree = dem.map(row => row.map(v => v === null ? null : 0));
    let validCells = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const receiver = directions[r][c].receiver;
      if (dem[r][c] === null) continue;
      validCells++;
      if (receiver) indegree[receiver.row][receiver.col]++;
    }
    const queue = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (dem[r][c] !== null && indegree[r][c] === 0) queue.push([r, c]);
    }
    let processed = 0;
    for (let head = 0; head < queue.length; head++) {
      const [r, c] = queue[head];
      processed++;
      const receiver = directions[r][c].receiver;
      if (!receiver) continue;
      accumulation[receiver.row][receiver.col] += accumulation[r][c];
      indegree[receiver.row][receiver.col]--;
      if (indegree[receiver.row][receiver.col] === 0) queue.push([receiver.row, receiver.col]);
    }
    if (processed !== validCells) throw new Error("D8 graph contains a cycle; accumulation aborted");
    return { ...flow, accumulation, processed_cells: processed };
  }


  // Min-heap used by Priority-Flood. Entries are [spill elevation, row, col].
  function heapPush(heap, item) {
    let i = heap.length;
    heap.push(item);
    while (i > 0) {
      const p = Math.floor((i - 1) / 2);
      if (heap[p][0] <= item[0]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = item;
  }

  function heapPop(heap) {
    const first = heap[0];
    const last = heap.pop();
    if (heap.length) {
      let i = 0;
      while (true) {
        let child = i * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
        if (heap[child][0] >= last[0]) break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return first;
  }

  // Grid edges and cells adjacent to NoData are treated as outlets.
  function fillDepressions(dem, options) {
    const shape = validate(dem, options);
    const filled = dem.map(row => row.slice());
    const visited = dem.map(row => row.map(() => false));
    const heap = [];
    const seed = (r, c) => {
      if (dem[r][c] === null || visited[r][c]) return;
      visited[r][c] = true;
      heapPush(heap, [filled[r][c], r, c]);
    };
    for (let r = 0; r < shape.rows; r++) for (let c = 0; c < shape.cols; c++) {
      if (dem[r][c] === null) continue;
      const edge = r === 0 || c === 0 || r === shape.rows - 1 || c === shape.cols - 1;
      const touchesNoData = DIRECTIONS.some(d => {
        const nr = r + d.dy, nc = c + d.dx;
        return nr >= 0 && nr < shape.rows && nc >= 0 && nc < shape.cols && dem[nr][nc] === null;
      });
      if (edge || touchesNoData) seed(r, c);
    }
    let filledCells = 0, maxFillDepthM = 0;
    while (heap.length) {
      const [spill, r, c] = heapPop(heap);
      for (const d of DIRECTIONS) {
        const nr = r + d.dy, nc = c + d.dx;
        if (nr < 0 || nr >= shape.rows || nc < 0 || nc >= shape.cols ||
            visited[nr][nc] || dem[nr][nc] === null) continue;
        visited[nr][nc] = true;
        if (filled[nr][nc] < spill) {
          const depth = spill - filled[nr][nc];
          filled[nr][nc] = spill;
          filledCells++;
          if (depth > maxFillDepthM) maxFillDepthM = depth;
        }
        heapPush(heap, [filled[nr][nc], nr, nc]);
      }
    }
    const validCells = dem.reduce((n, row) => n + row.filter(v => v !== null).length, 0);
    const visitedCells = visited.reduce((n, row) => n + row.filter(Boolean).length, 0);
    if (validCells !== visitedCells) throw new Error("Priority-Flood could not reach every valid DEM cell");
    return { dem: filled, filled_cells: filledCells, max_fill_depth_m: maxFillDepthM,
      valid_cells: validCells, method: "priority-flood",
      boundary_policy: "grid-edge-and-NoData-adjacent-cells" };
  }

  function sinks(dem, options) {
    const flow = flowDirections(dem, options);
    const found = [];
    for (let r = 0; r < flow.rows; r++) for (let c = 0; c < flow.cols; c++) {
      const cell = flow.directions[r][c];
      if (cell.status === "sink_or_flat" || cell.status === "isolated") {
        found.push({ row: r, col: c, elevation_m: dem[r][c], status: cell.status,
          edge: r === 0 || c === 0 || r === flow.rows - 1 || c === flow.cols - 1 });
      }
    }
    return found;
  }

  function traceDownstream(dem, start, options) {
    const flow = flowDirections(dem, options);
    if (!start || !Number.isInteger(start.row) || !Number.isInteger(start.col) ||
        start.row < 0 || start.row >= flow.rows || start.col < 0 || start.col >= flow.cols) {
      throw new RangeError("start cell is outside the DEM");
    }
    if (dem[start.row][start.col] === null) throw new TypeError("cannot trace from a NoData cell");
    const path = [];
    const seen = new Set();
    let current = { row: start.row, col: start.col };
    while (current) {
      const key = current.row + "," + current.col;
      if (seen.has(key)) throw new Error("cycle detected while tracing D8 path");
      seen.add(key);
      path.push({ ...current, elevation_m: dem[current.row][current.col] });
      const cell = flow.directions[current.row][current.col];
      current = cell.receiver;
    }
    const last = path[path.length - 1];
    return { path, terminal_status: flow.directions[last.row][last.col].status };
  }

  // Delineate all upstream cells that drain to a selected outlet cell.
  function watershed(dem, outlet, options) {
    const flow = flowDirections(dem, options);
    if (!outlet || !Number.isInteger(outlet.row) || !Number.isInteger(outlet.col) ||
        outlet.row < 0 || outlet.row >= flow.rows || outlet.col < 0 || outlet.col >= flow.cols) {
      throw new RangeError("outlet cell is outside the DEM");
    }
    if (dem[outlet.row][outlet.col] === null) throw new TypeError("outlet cannot be a NoData cell");
    const upstream = Array.from({ length: flow.rows }, () => Array.from({ length: flow.cols }, () => []));
    for (let r = 0; r < flow.rows; r++) for (let c = 0; c < flow.cols; c++) {
      const receiver = flow.directions[r][c].receiver;
      if (receiver) upstream[receiver.row][receiver.col].push({ row: r, col: c });
    }
    const mask = dem.map(row => row.map(v => v === null ? null : false));
    const queue = [{ row: outlet.row, col: outlet.col }];
    mask[outlet.row][outlet.col] = true;
    const cells = [];
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head];
      cells.push(cell);
      for (const source of upstream[cell.row][cell.col]) {
        if (!mask[source.row][source.col]) {
          mask[source.row][source.col] = true;
          queue.push(source);
        }
      }
    }
    const area = cells.length * flow.cellSizeX * flow.cellSizeY;
    return { mask, cells, cell_count: cells.length, area_m2: area, area_km2: area / 1000000 };
  }

  // A simple contributing-cell threshold. It is not a calibrated channel-initiation model.
  function streamMask(dem, thresholdCells, options) {
    if (!Number.isInteger(thresholdCells) || thresholdCells < 1) {
      throw new RangeError("thresholdCells must be a positive integer");
    }
    const result = flowAccumulation(dem, options);
    return {
      threshold_cells: thresholdCells,
      mask: result.accumulation.map(row => row.map(v => v === null ? null : v >= thresholdCells)),
      accumulation: result.accumulation
    };
  }

  return { DIRECTIONS, validate, fillDepressions, flowDirections, flowAccumulation, sinks, traceDownstream, watershed, streamMask };
});
