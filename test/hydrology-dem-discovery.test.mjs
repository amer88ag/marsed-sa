import test from "node:test";
import assert from "node:assert/strict";
import { discover } from "../tools/hydrology/discover-dem-tiles.mjs";

test("discovers intersecting GeoTIFF assets from a static STAC catalog", async () => {
  const docs = new Map([
    ["https://catalog.test/", { type: "Catalog", links: [{ rel: "child", href: "region.json" }] }],
    ["https://catalog.test/region.json", { type: "Catalog", links: [{ rel: "item", href: "tile.json" }, { rel: "item", href: "outside.json" }] }],
    ["https://catalog.test/tile.json", { type: "Feature", id: "tile-a", bbox: [42, 17, 43, 18], assets: { data: { href: "tile.tif", type: "image/tiff; application=geotiff; profile=cloud-optimized", roles: ["data"] } } }],
    ["https://catalog.test/outside.json", { type: "Feature", id: "tile-b", bbox: [10, 10, 11, 11], assets: {} }]
  ]);
  const fetchImpl = async url => ({ ok: docs.has(url), status: 200, json: async () => docs.get(url) });
  const result = await discover({ catalog: "https://catalog.test/", bbox: [42.2, 17.2, 42.8, 17.8], fetchImpl });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "tile-a");
  assert.equal(result[0].assets[0].href, "https://catalog.test/tile.tif");
});

test("uses a STAC API search link and follows next pages", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === "https://api.test/") return { ok: true, json: async () => ({ links: [{ rel: "search", href: "/search", method: "POST" }] }) };
    if (url === "https://api.test/search") return { ok: true, json: async () => ({ features: [{ id: "one", bbox: [42, 17, 43, 18], assets: {} }], links: [{ rel: "next", href: "/search?page=2", method: "GET" }] }) };
    if (url === "https://api.test/search?page=2") return { ok: true, json: async () => ({ features: [{ id: "two", bbox: [42, 17, 43, 18], assets: {} }], links: [] }) };
    throw new Error("Unexpected URL " + url);
  };
  const result = await discover({ catalog: "https://api.test/", bbox: [42, 17, 43, 18], fetchImpl });
  assert.deepEqual(result.map(item => item.id), ["one", "two"]);
  assert.equal(calls[1].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[1].options.body).bbox, [42, 17, 43, 18]);
});

test("rejects malformed bbox input through public validation", async () => {
  await assert.rejects(
    () => discover({ catalog: "https://catalog.test/", bbox: [43, 17, 42, 18], fetchImpl: async () => { throw new Error("should not fetch"); } }),
    /Invalid WGS84 bbox/
  );
});

test("fails rather than returning silently truncated pagination", async () => {
  const fetchImpl = async url => {
    if (url === "https://api.test/") return { ok: true, json: async () => ({ links: [{ rel: "search", href: "/search", method: "GET" }] }) };
    const u = new URL(url);
    const page = Number(u.searchParams.get("page") || 1);
    return { ok: true, json: async () => ({ features: [], links: page === 1 ? [{ rel: "next", href: "/search?page=2" }] : [] }) };
  };
  await assert.rejects(
    () => discover({ catalog: "https://api.test/", bbox: [42, 17, 43, 18], maxPages: 1, fetchImpl }),
    /pagination limit reached/
  );
});

test("rejects invalid page limits before network access", async () => {
  await assert.rejects(
    () => discover({ catalog: "https://catalog.test/", bbox: [42, 17, 43, 18], maxPages: 0, fetchImpl: async () => { throw new Error("should not fetch"); } }),
    /maxPages must be an integer/
  );
});
