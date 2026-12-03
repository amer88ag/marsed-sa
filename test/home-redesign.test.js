"use strict";
// Root dashboard joins the dark app skin and the shared dock (owner request 2026-11-30).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("assets/css/app-skin.css", "utf8");
const js = fs.readFileSync("assets/js/app-shell.js", "utf8");

test("index.html uses the app skin, the dock and the iPhone safe area", () => {
  assert.match(html, /<body class="app-skin home">/);
  assert.match(html, /href="assets\/css\/app-skin\.css"/);
  assert.match(html, /<script src="assets\/js\/app-shell\.js"><\/script>/);
  assert.match(html, /viewport-fit=cover/);
  assert.ok(html.indexOf("assets/css/app-skin.css") > html.indexOf("assets/css/observatory-ui.css"), "skin must load after the base styles");
});

test("home keeps its section nav (anchors, geo/, admin/ are not in the dock)", () => {
  assert.match(css, /body\.app-skin\.home \.global-nav\{display:flex!important/);
  for (const href of ['href="index.html#weather"', 'href="geo/"', 'href="admin/"']) assert.ok(html.includes(href), href);
});

test("dock links resolve from the site root, so they work on / and on section pages", () => {
  assert.match(js, /new URL\("\.\.\/\.\.\/", document\.currentScript\.src\)/);
  assert.match(js, /a\.href = ROOT \+ \(it\.href \|\| \(it\.slug \+ "\/"\)\)/);
  assert.match(js, /if \(it\.slug === here \|\| \(it\.also && it\.also\.indexOf\(here\) >= 0\)\) a\.setAttribute\("aria-current", "page"\)/, "the dashboard tab is marked current at the root");
});

test("no hard-coded 15-minute rain window: the label comes from the response interval", () => {
  assert.doesNotMatch(html, /valid_interval_seconds\/60\):15\)/);
  assert.match(html, /الهطول خلال الفترة الحالية/);
});

test("every page declares the weather app icon, and the icon files exist", () => {
  const glob = ["index.html", "admin", "air", "app", "earth-memory", "elevation", "events", "flights", "geo", "layers", "models", "sat-radar", "satellite", "seasons"]
    .map(p => p.endsWith(".html") ? p : p + "/index.html").concat("satellite/coverage.html");
  for (const p of glob) {
    const h = fs.readFileSync(p, "utf8");
    const pre = p.includes("/") ? "../" : "";
    assert.ok(h.includes('<link rel="apple-touch-icon" href="' + pre + 'assets/icons/icon-180.png">'), p);
    assert.ok(h.includes('<link rel="manifest" href="' + pre + 'manifest.webmanifest">'), p);
  }
  const m = JSON.parse(fs.readFileSync("manifest.webmanifest", "utf8"));
  for (const i of m.icons) assert.ok(fs.existsSync(i.src), i.src);
  for (const s of [180, 192, 512]) {
    const b = fs.readFileSync("assets/icons/icon-" + s + ".png");
    assert.equal(b.readUInt32BE(16), s, "png width " + s); assert.equal(b.readUInt32BE(20), s, "png height " + s);
  }
});
