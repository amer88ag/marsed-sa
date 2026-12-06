"use strict";
// «تعرّف على ما تراه الكاميرا»: names only what the plate solve found in the photo.
// Checked in Chromium with a synthetic star image; a real night sky on a real phone is still needed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const SS = require("../src/services/sky/seen-stars.js");

test("build keeps only matched catalogue ids, counts the unknown lights, refuses a failed solve", () => {
  assert.equal(SS.build({ ok: false, reason: "too_few_stars" }, 3, [], 0.1, 0), null);
  assert.equal(SS.build({ ok: true, matches: [] }, 3, [], 0.1, 0), null);
  const s = SS.build({ ok: true, matches: [{ id: 4, x: 1, y: 1 }, { id: 9, x: 5, y: 5 }, { id: 4, x: 1, y: 1 }] }, 12, ["jupiter"], 0.2, 1000);
  assert.deepEqual(s.starIds, [4, 9]); assert.deepEqual(s.planetIds, ["jupiter"]); assert.equal(s.unknown, 9);
});

test("a planet counts as seen only when a detected light (not already a star) is at its predicted place", () => {
  const sources = [{ x: 100, y: 100 }, { x: 300, y: 300 }];
  const planets = [{ id: "jupiter", x: 102, y: 99 }, { id: "mars", x: 200, y: 200 }, { id: "venus", x: 300, y: 301 }];
  assert.deepEqual(SS.planetHits(planets, sources, [{ x: 300, y: 300 }], 6), ["jupiter"], "mars: nothing there; venus: that light is a matched star");
  assert.deepEqual(SS.planetHits(null, sources, [], 6), []);
});

test("results expire after 10 minutes; summary is honest about age, unknown lights and an off-screen view", () => {
  const s = SS.build({ ok: true, matches: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 9, y: 9 }, { id: 3, x: 20, y: 20 }] }, 5, [], 0.12, 0);
  assert.equal(SS.isFresh(s, 599000), true); assert.equal(SS.isFresh(s, 601000), false); assert.equal(SS.isFresh(null, 0), false);
  const t = SS.summary(s, 30000, 3);
  assert.match(t, /3 نجوم/); assert.match(t, /0\.12°/); assert.match(t, /قبل 30 ث/); assert.match(t, /2 نقطة ضوئية أخرى لم تُعرف/);
  assert.match(SS.summary(s, 30000, 0), /وجّه الكاميرا إلى المنطقة التي صوّرتها/);
  assert.equal(SS.summary(null, 0, 0), "");
});

test("Arabic number agreement for star counts", () => {
  assert.equal(SS.starsAr(1), "نجم واحد"); assert.equal(SS.starsAr(2), "نجمان"); assert.equal(SS.starsAr(7), "7 نجوم"); assert.equal(SS.starsAr(16), "16 نجماً");
});

test("sky page: button starts from a tap, draws only seen objects, hides lines/moon, and is cached offline", () => {
  const app = fs.readFileSync("sky/sky-app.js", "utf8"), html = fs.readFileSync("sky/index.html", "utf8"), sw = fs.readFileSync("sky/sw.js", "utf8");
  assert.match(html, /id="arSeen" type="button" class="pri">تعرّف على ما تراه</, "always tappable: explains why when the camera is not ready");
  assert.match(html, /src\/services\/sky\/seen-stars\.js/); assert.match(sw, /seen-stars\.js/);
  assert.match(app, /\$\("arSeen"\)\.onclick = function/);
  assert.match(app, /if \(SEEN && !seenSet\[i\]\) continue;/);
  assert.match(app, /if \(!F\) S\.cons\.forEach\(function \(c\) \{ if \(SEEN \|\| !AR\.showLines\) return;/);
  assert.match(app, /if \(SEEN && SEEN\.planetIds\.indexOf\(p\.id\) < 0\) return;/);
  assert.match(app, /if \(!ctx\) \{ AR\.seen = null; return; \}/, "a failed solve never shows guessed names");
  assert.match(app, /AR\.active = false; AR\.seen = null;/);
});

test("small phones: the camera button bar stays one swipeable row so it never covers the identification circle", () => {
  const html = fs.readFileSync("sky/index.html", "utf8");
  assert.match(html, /@media \(max-width:480px\),\(max-height:480px\)\{\.arbar\{flex-wrap:nowrap;[^}]*overflow-x:auto/);
  assert.match(html, /\.arbar button\{[^}]*min-height:40px/, "touch targets unchanged");
});

test("iPhone: the camera video is never hidden (WebKit pauses muted videos it treats as invisible → black screen)", () => {
  for (const f of ["sky/sky-app.js", "moon/moon-app.js", "sky/index.html", "moon/index.html"]) {
    const t = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(t, /video\.style\.visibility|v\.style\.visibility|<video[^>]*visibility:hidden/, f);
  }
  const app = fs.readFileSync("sky/sky-app.js", "utf8"), html = fs.readFileSync("sky/index.html", "utf8");
  assert.match(html, /<p class="status" id="arCamState" role="status"/, "camera state is shown under the box too");
  assert.match(html, /scroll-margin-top:calc\(env\(safe-area-inset-top,0px\) \+ 8px\)/);
  assert.match(app, /try \{ drawFrame\(\); \} catch \(e\)/, "one bad frame does not stop the overlay");
});

test("camera layers: lines and stars can each be switched off, the choice is remembered, «تعرّف» results still show", () => {
  const app = fs.readFileSync("sky/sky-app.js", "utf8"), html = fs.readFileSync("sky/index.html", "utf8");
  assert.match(html, /<button id="arStars" type="button" aria-pressed="true">النجوم: تعمل<\/button><button id="arLines" type="button" aria-pressed="true">الخطوط: تعمل<\/button>/);
  assert.match(app, /if \(SEEN \|\| !AR\.showLines\) return;/);
  assert.match(app, /if \(!SEEN && !AR\.showStars\) break;/, "stars hidden only outside «تعرّف» mode");
  assert.match(app, /if \(!SEEN && !AR\.showStars\) return;/, "planets follow the stars switch");
  assert.match(app, /if \(mq && !F && !SEEN && AR\.showStars\)/, "Moon follows the stars switch");
  assert.match(app, /localStorage\.setItem\("marsed\.sky\.arLayers"/);
});
