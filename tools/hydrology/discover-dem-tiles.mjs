#!/usr/bin/env node
/**
 * Discover Copernicus GLO-90 STAC items intersecting a bbox.
 *
 * Usage:
 *   node tools/hydrology/discover-dem-tiles.mjs --bbox 42.0,17.0,43.0,18.0
 *
 * The bbox order is west,south,east,north (WGS84). The script reads the public
 * STAC catalog; it does not download raster payloads or alter source data.
 */
import process from "node:process";

const DEFAULT_CATALOG = "https://copernicus-dem-90m-stac.s3.amazonaws.com/";
const MAX_PAGES = 100;
const MAX_CATALOGS = 2000;

function parseArgs(argv) {
  const args = { catalog: DEFAULT_CATALOG, bbox: null, maxPages: MAX_PAGES };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--bbox" && argv[i + 1]) args.bbox = argv[++i].split(",").map(Number);
    else if (argv[i] === "--catalog" && argv[i + 1]) args.catalog = argv[++i];
    else if (argv[i] === "--max-pages" && argv[i + 1]) args.maxPages = Number(argv[++i]);
    else if (argv[i] === "--help") args.help = true;
    else throw new Error("Unknown or incomplete argument: " + argv[i]);
  }
  if (args.help) return args;
  if (!args.bbox || args.bbox.length !== 4 || !args.bbox.every(Number.isFinite)) {
    throw new Error("--bbox is required: west,south,east,north");
  }
  const [w, s, e, n] = args.bbox;
  if (w < -180 || e > 180 || s < -90 || n > 90 || w >= e || s >= n) {
    throw new Error("Invalid WGS84 bbox bounds");
  }
  if (!Number.isInteger(args.maxPages) || args.maxPages < 1 || args.maxPages > 10000) {
    throw new Error("--max-pages must be an integer between 1 and 10000");
  }
  return args;
}

function intersects(a, b) {
  if (!Array.isArray(a) || a.length < 4) return false;
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function absolute(href, base) {
  return new URL(href, base).href;
}

async function getJson(url, fetchImpl) {
  const response = await fetchImpl(url, { headers: { accept: "application/geo+json, application/json" } });
  if (!response.ok) throw new Error("HTTP " + response.status + " for " + url);
  return response.json();
}

function dataAssets(item, itemUrl) {
  const assets = [];
  for (const [key, asset] of Object.entries(item.assets || {})) {
    const roles = Array.isArray(asset.roles) ? asset.roles : [];
    const type = String(asset.type || "").toLowerCase();
    const href = asset.href;
    if (!href || !(roles.includes("data") || type.includes("geotiff") || type.includes("image/tiff"))) continue;
    assets.push({ key, href: absolute(href, itemUrl), type: asset.type || null, roles });
  }
  return assets;
}

export async function discover({ catalog = DEFAULT_CATALOG, bbox, maxPages = MAX_PAGES, fetchImpl = fetch }) {
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10000) throw new Error("maxPages must be an integer between 1 and 10000");
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)) throw new Error("bbox must contain four finite WGS84 values");
  const [west, south, east, north] = bbox;
  if (west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north) throw new Error("Invalid WGS84 bbox bounds");
  const rootUrl = new URL(catalog).href;
  const root = await getJson(rootUrl, fetchImpl);
  const searchLink = (root.links || []).find(link => link.rel === "search" && link.href);
  const items = new Map();

  if (searchLink) {
    let nextUrl = absolute(searchLink.href, rootUrl);
    let method = String(searchLink.method || "GET").toUpperCase();
    let body = method === "POST" ? JSON.stringify({ bbox, limit: 100 }) : null;
    if (method === "GET") {
      const u = new URL(nextUrl);
      u.searchParams.set("bbox", bbox.join(","));
      u.searchParams.set("limit", "100");
      nextUrl = u.href;
    }
    let page = 0;
    for (; nextUrl && page < maxPages; page++) {
      const response = await fetchImpl(nextUrl, {
        method, headers: { accept: "application/geo+json, application/json", ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body } : {})
      });
      if (!response.ok) throw new Error("STAC search HTTP " + response.status + " for " + nextUrl);
      const collection = await response.json();
      for (const item of collection.features || []) {
        if (item.id && intersects(item.bbox, bbox)) items.set(item.id, { id: item.id, bbox: item.bbox, assets: dataAssets(item, nextUrl) });
      }
      const next = (collection.links || []).find(link => link.rel === "next" && link.href);
      nextUrl = next ? absolute(next.href, nextUrl) : null;
      method = next && next.method ? String(next.method).toUpperCase() : "GET";
      body = next && next.body ? JSON.stringify(next.body) : null;
    }
    if (nextUrl && page >= maxPages) throw new Error("STAC pagination limit reached; results are incomplete. Increase --max-pages.");
  } else {
    // Static STAC catalogs expose child catalogs and/or item links.
    const queue = [rootUrl];
    const visited = new Set();
    while (queue.length && visited.size < MAX_CATALOGS) {
      const url = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);
      const doc = url === rootUrl ? root : await getJson(url, fetchImpl);
      if (doc.type === "Feature" && doc.id) {
        if (intersects(doc.bbox, bbox)) items.set(doc.id, { id: doc.id, bbox: doc.bbox, assets: dataAssets(doc, url) });
        continue;
      }
      for (const link of doc.links || []) {
        if (!link.href) continue;
        if (link.rel === "child" || link.rel === "item") {
          queue.push(absolute(link.href, url));
        }
      }
    }
    if (queue.length) throw new Error("Catalog traversal safety limit reached; results are incomplete. Narrow the catalog or use a STAC API search link");
  }

  return [...items.values()].sort((a, b) => a.id.localeCompare(b.id));
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  try {
    const args = parseArgs(process.argv);
    if (args.help) {
      process.stdout.write("Usage: node tools/hydrology/discover-dem-tiles.mjs --bbox west,south,east,north [--catalog URL] [--max-pages N]\n");
    } else {
      const results = await discover(args);
      process.stdout.write(JSON.stringify({ catalog: args.catalog, bbox: args.bbox, item_count: results.length, items: results }, null, 2) + "\n");
      if (!results.length) process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write("DEM discovery failed: " + error.message + "\n");
    process.exitCode = 1;
  }
}
