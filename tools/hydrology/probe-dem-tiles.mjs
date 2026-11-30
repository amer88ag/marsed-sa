#!/usr/bin/env node
/**
 * Probe canonical Copernicus GLO-90 COG object keys for a WGS84 bbox.
 * Candidate names are generated from the documented 1x1 degree grid, then
 * verified with HTTP HEAD. No raster bytes are downloaded.
 *
 * Usage: node tools/hydrology/probe-dem-tiles.mjs --bbox west,south,east,north
 */
import process from "node:process";

const BASE = "https://copernicus-dem-90m.s3.eu-central-1.amazonaws.com/";
const MAX_TILES = 400;
const PROBE_CONCURRENCY = 8;

function tileToken(value, positive, negative, width) {
  const abs = String(Math.abs(value)).padStart(width, "0");
  return (value < 0 ? negative : positive) + abs + "_00";
}

export function tileKeysForBbox(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) throw new Error("bbox must contain four finite WGS84 values");
  const [west, south, east, north] = bbox;
  if (west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north) throw new Error("Invalid WGS84 bbox bounds");
  const minLat = Math.floor(south);
  const maxLat = Math.ceil(north) - 1;
  const minLon = Math.floor(west);
  const maxLon = Math.ceil(east) - 1;
  const count = (maxLat - minLat + 1) * (maxLon - minLon + 1);
  if (count > MAX_TILES) throw new Error("BBox spans too many 1-degree tiles; split the study area");
  const keys = [];
  for (let lat = minLat; lat <= maxLat; lat++) {
    for (let lon = minLon; lon <= maxLon; lon++) {
      const name = "Copernicus_DSM_COG_30_" +
        tileToken(lat, "N", "S", 2) + "_" +
        tileToken(lon, "E", "W", 3) + "_DEM";
      keys.push({ name, url: BASE + name + "/" + name + ".tif" });
    }
  }
  return keys;
}

export async function probeTiles({ bbox, fetchImpl = fetch }) {
  const candidates = tileKeysForBbox(bbox);
  const results = [];
  for (let offset = 0; offset < candidates.length; offset += PROBE_CONCURRENCY) {
    const batch = candidates.slice(offset, offset + PROBE_CONCURRENCY);
    const checked = await Promise.all(batch.map(async candidate => {
      try {
        let response = await fetchImpl(candidate.url, { method: "HEAD" });
        let verificationMethod = "HEAD";
        // Some object gateways reject HEAD while supporting byte-range GET.
        // Only request one byte; never fetch the full raster.
        if (response.status === 405 || response.status === 501) {
          response = await fetchImpl(candidate.url, { method: "GET", headers: { Range: "bytes=0-0" } });
          verificationMethod = "GET_RANGE";
        }
        const rangeVerified = response.status === 206;
        const available = response.ok && (verificationMethod !== "GET_RANGE" || rangeVerified);
        return { ...candidate, status: response.status, available, verificationMethod, contentLength: response.headers?.get?.("content-length") ?? null, contentType: response.headers?.get?.("content-type") ?? null };
      } catch (error) {
        return { ...candidate, status: null, available: false, error: error.message };
      }
    }));
    results.push(...checked);
  }
  return results;
}

function parseArgs(argv) {
  const i = argv.indexOf("--bbox");
  if (i < 0 || !argv[i + 1]) throw new Error("--bbox is required: west,south,east,north");
  const bbox = argv[i + 1].split(",").map(Number);
  tileKeysForBbox(bbox);
  return bbox;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href) {
  try {
    const bbox = parseArgs(process.argv);
    const results = await probeTiles({ bbox });
    process.stdout.write(JSON.stringify({ source: "Copernicus DEM GLO-90 public COG", bbox, candidate_count: results.length, available_count: results.filter(x => x.available).length, results }, null, 2) + "\n");
    if (!results.some(x => x.available)) process.exitCode = 2;
  } catch (error) {
    process.stderr.write("DEM tile probe failed: " + error.message + "\n");
    process.exitCode = 1;
  }
}
