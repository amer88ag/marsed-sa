"use strict";
// Regression (owner, iPhone, 2026-12-03: «المعلومات خارج الشاشة»): event tooltips on this right-to-left page
// were drawn off the screen, events east of 59.5°E could not be brought into view because of the
// Saudi frame's map edge, and English USGS place names were reordered by the Arabic text.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const NE = require("../src/services/hazards/natural-events.js");

test("events map: details open in a popup centred on screen, within a pan limit that covers the events region", () => {
  const h = fs.readFileSync("events/index.html", "utf8");
  assert.doesNotMatch(h, /\.bindTooltip\(esc\(tip\)/, "no edge-bound tooltips for events");
  assert.match(h, /\.bindPopup\(html,\{maxWidth:/);
  assert.match(h, /map\.on\("popupopen",function\(ev\)\{setTimeout\(function\(\)\{var sz=map\.getSize\(\),pt=map\.latLngToContainerPoint/);
  assert.match(h, /map\.setMaxBounds\(\[\[R\.south-12,R\.west-15\],\[R\.north\+12,R\.east\+15\]\]\);map\.fitBounds\(\[\[R\.south,R\.west\],\[R\.north,R\.east\]\]/);
  assert.ok(NE.REGION.east > 59.5, "the events region really extends past the Saudi frame edge");
});

test("events page isolates English place names from the surrounding Arabic (bdi)", () => {
  const h = fs.readFileSync("events/index.html", "utf8");
  assert.ok((h.match(/<bdi dir="auto">/g) || []).length >= 3, "popup, strongest-quake card and list");
});
