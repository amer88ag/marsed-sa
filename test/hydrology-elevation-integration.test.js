const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const page = fs.readFileSync("elevation/index.html", "utf8");

test("elevation page loads the D8 grid engine after terrain engine", () => {
  const terrain = page.indexOf('../src/services/terrain/terrain.js');
  const hydrology = page.indexOf('../src/services/hydrology/grid.js');
  assert.ok(terrain >= 0 && hydrology > terrain);
});

test("elevation page displays local Priority-Flood conditioning metrics", () => {
  assert.match(page, /HydrologyGrid\.fillDepressions/);
  assert.match(page, /id="filledCells"/);
  assert.match(page, /id="fillDepth"/);
  assert.match(page, /Priority-Flood/);
});

test("elevation page inline JavaScript parses", () => {
  const scripts = [...page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(m => m[1].trim()).filter(Boolean);
  for (const script of scripts) new vm.Script(script, { filename: "elevation/index.html" });
});
