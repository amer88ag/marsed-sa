// Offline support for the sky guide only (scope: /sky/). Caches the page, its scripts and the star
// catalogue so the basic sky map works without a connection after the first visit.
// Network-first for everything, falling back to the cache; cross-origin requests (clouds) are not cached.
"use strict";
const CACHE = "marsed-sky-v5";
const ASSETS = [
  "./", "./index.html", "./sky-app.js",
  "../data/sky/stars.json", "../data/sky/constellations.json", "../config/sky-names-ar.json", "../vendor/wmm/2025/wmm-2025.json",
  "../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js",
  "../src/platform/http/client.js", "../src/platform/geo/cities.js", "../src/platform/geo/my-location.js",
  "../src/services/sky/sky-engine.js", "../src/services/sky/magnetic-declination.js", "../src/services/sky/device-pose.js", "../src/services/sky/star-match.js", "../src/services/sky/ar-view.js", "../src/services/sky/point-identify.js", "../src/services/sky/seen-stars.js", "../src/platform/media/camera-stream.js", "../src/services/sky/ar-guide.js",
  "../vendor/satellite.js/6.0.1/satellite.min.js", "../src/platform/data/source-state.js", "../src/services/space/sat-radar.js",
  "../assets/css/app-skin.css", "../assets/js/app-shell.js", "../assets/icons/icon.svg",
];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k.indexOf("marsed-sky-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
});
