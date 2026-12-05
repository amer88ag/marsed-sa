"use strict";
// Camera start on phones (sky guide + moon camera): permission refused, no camera, camera busy,
// stream that never delivers frames, autoplay blocked, stream ended + retry, constraint fallback.
// These are simulations of the browser API; real-device behaviour still needs an iPhone/Android test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const CS = require("../src/platform/media/camera-stream.js");

function fakeTrack() { const l = {}; return { stopped: false, stop() { this.stopped = true; }, addEventListener(n, f) { l[n] = f; }, fire(n) { l[n] && l[n](); } }; }
function fakeStream() { const t = fakeTrack(); return { track: t, getTracks: () => [t], getVideoTracks: () => [t] }; }
function fakeVideo(behaviour) {
  const l = {};
  const v = { attrs: {}, muted: false, srcObject: null, videoWidth: 0, paused: true,
    setAttribute(k, val) { this.attrs[k] = val; }, addEventListener(n, f) { l[n] = f; }, removeEventListener(n) { delete l[n]; },
    play() {
      if (behaviour === "blocked") return Promise.reject(Object.assign(new Error("autoplay"), { name: "NotAllowedError" }));
      if (behaviour === "noframes") return new Promise(() => {}); // never resolves, no frames
      v.videoWidth = 1280; v.paused = false; setTimeout(() => l.playing && l.playing(), 5); return Promise.resolve();
    } };
  return v;
}
const env = (gum, secure = true) => ({ isSecureContext: secure, navigator: { mediaDevices: { getUserMedia: gum } } });
const err = name => Object.assign(new Error(name), { name });

test("success: playsinline + muted set before play(), resolves only once frames arrive", async () => {
  const s = fakeStream(), v = fakeVideo("ok");
  const r = await CS.start(v, { env: env(async () => s), timeoutMs: 500 });
  assert.equal(r.stream, s); assert.equal(v.srcObject, s); assert.equal(v.muted, true);
  assert.ok("playsinline" in v.attrs && "webkit-playsinline" in v.attrs);
  assert.equal(s.track.stopped, false);
});

test("permission refused → 'denied' with iPhone settings path, retry offered", async () => {
  await assert.rejects(CS.start(fakeVideo("ok"), { env: env(async () => { throw err("NotAllowedError"); }) }), c => c.code === "denied" && /Safari/.test(c.ar) && c.retry === true);
});

test("no camera / unsupported / insecure page: no retry button", async () => {
  await assert.rejects(CS.start(fakeVideo("ok"), { env: env(async () => { throw err("NotFoundError"); }) }), c => c.code === "not_found" && c.retry === false);
  await assert.rejects(CS.start(fakeVideo("ok"), { env: { isSecureContext: true, navigator: {} } }), c => c.code === "unsupported" && c.retry === false);
  await assert.rejects(CS.start(fakeVideo("ok"), { env: env(async () => fakeStream(), false) }), c => c.code === "insecure" && c.retry === false);
});

test("camera busy (NotReadableError) → clear message with retry", async () => {
  await assert.rejects(CS.start(fakeVideo("ok"), { env: env(async () => { throw err("NotReadableError"); }) }), c => c.code === "busy" && c.retry);
});

test("stream that never shows frames (the iPhone black screen) times out, stops the tracks, no endless loading", async () => {
  const s = fakeStream(), v = fakeVideo("noframes");
  await assert.rejects(CS.start(v, { env: env(async () => s), timeoutMs: 60 }), c => c.code === "no_frames" && /إعادة المحاولة/.test(c.ar) && c.retry);
  assert.equal(s.track.stopped, true); assert.equal(v.srcObject, null);
});

test("autoplay blocked → 'play_blocked', tracks stopped, retry offered", async () => {
  const s = fakeStream();
  await assert.rejects(CS.start(fakeVideo("blocked"), { env: env(async () => s), timeoutMs: 200 }), c => c.code === "play_blocked" && c.retry);
  assert.equal(s.track.stopped, true);
});

test("unsatisfiable constraints fall back once to the given constraints", async () => {
  const calls = [], s = fakeStream();
  const r = await CS.start(fakeVideo("ok"), { constraints: { video: { deviceId: { exact: "x" } } }, fallback: { video: true },
    env: env(async c => { calls.push(c); if (calls.length === 1) throw err("OverconstrainedError"); return s; }), timeoutMs: 300 });
  assert.equal(r.stream, s); assert.deepEqual(calls[1], { video: true });
});

test("stream ended (app backgrounded) is reported once; a new start works (retry)", async () => {
  const s = fakeStream(); let ended = 0, msg = "";
  const r = await CS.start(fakeVideo("ok"), { env: env(async () => s), timeoutMs: 300 });
  CS.watch(r.stream, c => { ended++; msg = c.ar; });
  s.track.fire("ended"); s.track.fire("ended");
  assert.equal(ended, 1); assert.match(msg, /توقف بث الكاميرا/); assert.match(msg, /إعادة المحاولة/);
  const r2 = await CS.start(fakeVideo("ok"), { env: env(async () => fakeStream()), timeoutMs: 300 });
  assert.ok(r2.stream);
});

test("pages start the camera only from a tap, use the shared starter, and expose a retry button", () => {
  const sky = fs.readFileSync("sky/sky-app.js", "utf8"), skyHtml = fs.readFileSync("sky/index.html", "utf8");
  const moon = fs.readFileSync("moon/moon-app.js", "utf8");
  assert.match(sky, /\$\("arStart"\)\.onclick = startAr;/); assert.match(sky, /\$\("arRetry"\)\.onclick = startCamera;/);
  assert.match(skyHtml, /id="arRetry"[^>]*hidden/);
  assert.match(sky, /CameraStream\.start\(v, \{/); assert.match(moon, /CameraStream\.start\(video, \{/);
  assert.doesNotMatch(sky + moon, /navigator\.mediaDevices\.getUserMedia\(/, "no direct getUserMedia outside the shared starter");
  // startCamera is only called from startAr (after the tap) and from the retry button.
  assert.equal((sky.match(/startCamera\(\);/g) || []).length, 1);
  for (const f of ["sky/index.html", "moon/index.html"]) assert.match(fs.readFileSync(f, "utf8"), /playsinline webkit-playsinline muted/);
});
