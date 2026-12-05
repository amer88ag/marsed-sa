// Offline support for the moon camera only (scope: /moon/): page, scripts, feature list, Arabic names,
// landing sites and the 2k reference map. The 4k map is cached only after it has been viewed.
"use strict";
const CACHE = "marsed-moon-v3";
const ASSETS = [
  "./", "./index.html", "./moon-app.js",
  "../data/moon/features.json", "../data/moon/lroc_color_poles_2k.jpg", "../config/moon-names-ar.json", "../config/moon-landings.json",
  "../vendor/astronomy-engine/2.1.19/astronomy.browser.min.js",
  "../src/platform/geo/cities.js", "../src/platform/geo/my-location.js",
  "../src/services/moon/moon-astro.js", "../src/services/moon/moon-match.js", "../src/services/moon/photo-log.js", "../src/services/moon/camera-controls.js", "../src/platform/media/camera-stream.js", "../src/services/sky/device-pose.js", "../src/services/sky/magnetic-declination.js", "../src/services/sky/ar-guide.js", "../vendor/wmm/2025/wmm-2025.json",
  "../assets/css/app-skin.css", "../assets/js/app-shell.js", "../assets/icons/icon.svg",
];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k.indexOf("marsed-moon-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
});
