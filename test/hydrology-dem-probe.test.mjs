import test from "node:test";
import assert from "node:assert/strict";
import { tileKeysForBbox, probeTiles } from "../tools/hydrology/probe-dem-tiles.mjs";

test("builds exact 1-degree GLO-90 candidates without adding an east/north boundary tile", () => {
  const keys = tileKeysForBbox([42, 17, 43, 18]);
  assert.equal(keys.length, 1);
  assert.equal(keys[0].name, "Copernicus_DSM_COG_30_N17_00_E042_00_DEM");
});

test("handles negative latitude and longitude tile tokens", () => {
  const keys = tileKeysForBbox([-1, -2, 0, -1]);
  assert.equal(keys.length, 1);
  assert.equal(keys[0].name, "Copernicus_DSM_COG_30_S02_00_W001_00_DEM");
});

test("rejects malformed and excessively large study areas", () => {
  assert.throws(() => tileKeysForBbox([42, 17, 42, 18]), /Invalid WGS84 bbox/);
  assert.throws(() => tileKeysForBbox([-180, -90, 180, 90]), /too many/);
});

test("probes candidate keys with HEAD and returns verified status only", async () => {
  const calls = [];
  const results = await probeTiles({
    bbox: [42, 17, 43, 18],
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, headers: { get: name => name === "content-length" ? "1234" : "image/tiff" } };
    }
  });
  assert.equal(calls[0].options.method, "HEAD");
  assert.equal(results[0].available, true);
  assert.equal(results[0].contentLength, "1234");
});

test("limits concurrent HEAD probes to protect the public data host", async () => {
  let active = 0;
  let maximum = 0;
  const results = await probeTiles({
    bbox: [40, 10, 45, 15],
    fetchImpl: async () => {
      active++;
      maximum = Math.max(maximum, active);
      await new Promise(resolve => setTimeout(resolve, 2));
      active--;
      return { ok: false, status: 404, headers: { get: () => null } };
    }
  });
  assert.equal(results.length, 25);
  assert.ok(maximum <= 8);
  assert.ok(results.every(item => item.available === false));
});
