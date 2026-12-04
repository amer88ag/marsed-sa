"use strict";
// Source-level guards for the mobile fixes (the layout itself was checked in Chromium emulation, not on a real iPhone).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("sky AR: info panel is placed above the button bar even for the placeholder text", () => {
  const src = fs.readFileSync("sky/sky-app.js", "utf8");
  const place = src.indexOf('el.style.bottom = (barH + 14) + "px"'), placeholder = src.indexOf("ضع الدائرة على نجم أو كوكب لعرض معلوماته");
  assert.ok(place > 0 && placeholder > 0 && place < placeholder, "placement must run before the placeholder early return");
});

test("sky AR: camera view fits a landscape phone and buttons are at least 40px tall", () => {
  const html = fs.readFileSync("sky/index.html", "utf8");
  assert.match(html, /min-height:min\(380px,calc\(100svh - 16px\)\)/);
  assert.match(html, /\.arbar button\{[^}]*min-height:40px/);
});

test("weather dashboard: a cached copy shown after a failed refresh keeps its own fetch time", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.match(html, /renderWeatherData\(fallback\.payload,fallback\.stored_at\?new Date\(fallback\.stored_at\):null\)/);
  assert.match(html, /آخر جلب ناجح: /);
  assert.match(html, /النوع: ناتج نموذج وليس رصد محطة/);
  const app = fs.readFileSync("app/index.html", "utf8");
  assert.match(app, /ناتج نموذج جوي \(وليس رصد محطة\)/);
  assert.doesNotMatch(app, /آخر تحديث للنموذج/, "the valid time of the values is not a model update time");
});

test("location from GPS is rounded to 0.1° on the flights and satellite pages", () => {
  for (const f of ["flights/index.html", "sat-radar/index.html"]) {
    const h = fs.readFileSync(f, "utf8");
    assert.match(h, /pos\.coords\.latitude\*10\)\/10/, f); assert.doesNotMatch(h, /pos\.coords\.latitude\*100\)\/100/, f);
  }
});
