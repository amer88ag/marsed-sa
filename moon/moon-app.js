// كاميرا القمر — page logic. Astronomy is local (MoonAstro). The map texture and feature list are
// static files (cached for offline use by sw.js). Photos stay on the device (IndexedDB).
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, A = Astronomy, D2R = Math.PI / 180;
  var S = { obs: null, place: null, live: true, date: new Date(), info: null, feats: [], names: null, landings: [], map: null, map4k: null, mapImg: null, view: { lat: 0, lon: 0, zoom: 1 }, toggles: { tonight: true, maria: true, craters: true, scholars: true, landings: true }, stream: null, track: null, last: null, cmp: [] };
  function f(x, n) { return x === null || x === undefined || !isFinite(x) ? "—" : Number(x).toFixed(n === undefined ? 1 : n); }
  function t(d) { return d ? new Date(d).toLocaleTimeString("ar-SA-u-nu-latn-ca-gregory", { hour: "2-digit", minute: "2-digit", hour12: false }) : "—"; }
  function dt(d) { return d ? new Date(d).toLocaleString("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "—"; }
  function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function status(m, err) { $("status").textContent = m; $("status").classList.toggle("error", !!err); }
  var COMPASS = ["الشمال", "الشمال الشرقي", "الشرق", "الجنوب الشرقي", "الجنوب", "الجنوب الغربي", "الغرب", "الشمال الغربي"];
  function compass(az) { return COMPASS[Math.round(((az % 360) + 360) % 360 / 45) % 8]; }

  // ---------- places & time ----------
  var places = {};
  (function () {
    var sel = $("place"), o = document.createElement("option"); o.value = MyLocation.KEY; o.textContent = "📍 موقعي الحالي (GPS)"; sel.appendChild(o);
    [["منطقة عسير", CityRegistry.placesFor("asir")], ["مدن المملكة", CityRegistry.placesFor("dashboard")]].forEach(function (g) {
      var og = document.createElement("optgroup"); og.label = g[0];
      Object.keys(g[1]).forEach(function (k) { if (places[k]) return; places[k] = g[1][k]; var op = document.createElement("option"); op.value = k; op.textContent = g[1][k].name; og.appendChild(op); });
      sel.appendChild(og);
    });
    var saved = null; try { saved = localStorage.getItem("marsed.moon.place"); } catch (e) {}
    sel.value = saved && saved !== MyLocation.KEY && places[saved] ? saved : (places.abha ? "abha" : Object.keys(places)[0]);
  })();
  function setPlace(p) { S.place = p; S.obs = new A.Observer(p.lat, p.lon, p.elev || 0); refresh(); }
  function choosePlace() {
    var v = $("place").value; try { localStorage.setItem("marsed.moon.place", v); } catch (e) {}
    if (v === MyLocation.KEY) { status("جارٍ تحديد موقعك… سيطلب المتصفح الإذن."); return MyLocation.request().then(function (p) { p.name = MyLocation.label(p, places); setPlace(p); }).catch(function (err) { $("place").value = places.abha ? "abha" : Object.keys(places)[0]; setPlace(places[$("place").value]); status(err.message + " استُخدمت مدينة بدلاً منه.", true); }); }
    setPlace(Object.assign({}, places[v])); return Promise.resolve();
  }
  $("place").onchange = choosePlace;
  function localInput(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); }
  $("when").value = localInput(new Date());
  $("when").onchange = function () { var d = new Date($("when").value); if (isNaN(d)) return; S.live = false; $("nowBtn").setAttribute("aria-pressed", "false"); S.date = d; refresh(); };
  $("nowBtn").onclick = function () { S.live = true; $("nowBtn").setAttribute("aria-pressed", "true"); S.date = new Date(); $("when").value = localInput(S.date); refresh(); };
  setInterval(function () { if (S.live && S.obs) { S.date = new Date(); refresh(true); } }, 60000);

  // ---------- facts ----------
  function refresh(quiet) {
    if (!S.obs) return;
    var i = S.info = MoonAstro.info(S.date, S.obs);
    $("phaseName").textContent = i.phase_ar + " · " + (i.waxing ? "متزايد" : "متناقص");
    var cells = [["الإضاءة", Math.round(i.illumination * 100) + "٪"], ["عمر القمر", f(i.age_days) + " يوم"], ["المسافة الآن", Math.round(i.dist_km).toLocaleString("en") + " كم"], ["القطر الظاهري", f(i.diam_deg * 60, 1) + "′ (دقيقة قوسية)"],
      ["الارتفاع", f(i.alt) + "° " + (i.alt > 0 ? "فوق الأفق" : "تحت الأفق")], ["الاتجاه (السمت)", f(i.az, 0) + "° — " + compass(i.az)]];
    $("facts").innerHTML = cells.map(function (c) { return "<div><small>" + c[0] + "</small><b>" + esc(c[1]) + "</b></div>"; }).join("");
    if (S.map) drawPhase();
    var rs = MoonAstro.riseSet(S.obs, S.date), p = MoonAstro.path(S.obs, S.date, 12, 60);
    $("pathBox").innerHTML = "<p class=\"sub-txt\">الشروق " + t(rs.rise) + " · العبور " + t(rs.transit) + " (ارتفاع " + f(rs.transit_alt, 0) + "°) · الغروب " + t(rs.set) + "</p><table><tr><th>الوقت</th><th>الارتفاع</th><th>الاتجاه</th></tr>" +
      p.filter(function (x, k) { return k % 2 === 0; }).map(function (x) { return "<tr><td>" + t(x.time) + "</td><td>" + (x.alt > 0 ? f(x.alt, 0) + "°" : "تحت الأفق") + "</td><td>" + compass(x.az) + "</td></tr>"; }).join("") + "</table>";
    if (!quiet || !S.ecl) {
      var e = S.ecl = MoonAstro.eclipses(S.obs, S.date, 3);
      $("eclBox").innerHTML = "<h2 style=\"font-size:14px\">خسوف القمر</h2><table><tr><th>الموعد (الذروة)</th><th>النوع</th><th>من موقعك</th></tr>" + e.lunar.map(function (x) { return "<tr><td>" + dt(x.peak) + "</td><td>" + x.kind_ar + (x.total_min ? " (الكلي " + Math.round(x.total_min) + " د)" : "") + "</td><td>" + esc(x.visibility_ar) + "</td></tr>"; }).join("") + "</table>" +
        "<h2 style=\"font-size:14px;margin-top:10px\">كسوف الشمس المرئي من موقعك</h2><table><tr><th>الموعد</th><th>النوع</th><th>نسبة الحجب</th></tr>" + e.solar_local.map(function (x) { return "<tr><td>" + dt(x.peak) + "</td><td>" + x.kind_ar + "</td><td>" + Math.round(x.obscuration * 100) + "٪ (ارتفاع الشمس " + f(x.sun_alt_at_peak, 0) + "°)</td></tr>"; }).join("") + "</table>" +
        "<p class=\"sub-txt\">الكسوفات القادمة عالمياً: " + e.solar_global.map(function (x) { return x.kind_ar + " " + dt(x.peak).split("،")[0]; }).join(" · ") + ". لا تنظر إلى الشمس أبداً دون نظارة كسوف معتمدة.</p>";
    }
    status("موقع الحساب: " + S.place.name + " · " + dt(S.date) + (S.live ? " (يتحدث كل دقيقة)" : ""));
  }

  // ---------- map texture ----------
  function loadTexture(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image(); img.onload = function () { var c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; var x = c.getContext("2d"); x.drawImage(img, 0, 0); var d = x.getImageData(0, 0, c.width, c.height).data, g = new Uint8ClampedArray(c.width * c.height), rgb = d; for (var i = 0; i < g.length; i++) g[i] = (d[4 * i] * 0.299 + d[4 * i + 1] * 0.587 + d[4 * i + 2] * 0.114); resolve({ w: c.width, h: c.height, data: g, rgba: rgb }); };
      img.onerror = function () { reject(new Error("تعذّر تحميل الخريطة")); }; img.src = src;
    });
  }
  function geoNow(cx, cy, r) {
    var i = S.info; return { cx: cx, cy: cy, r: r, rot: -i.parallactic, mirror: false, axis_pa: i.axis_pa, lib: i.libration, sun: i.subsolar };
  }
  function drawPhase() {
    var c = $("phaseImg"), x = c.getContext("2d"), W = c.width, H = c.height, img = x.createImageData(W, H), i = S.info;
    // Oriented as seen from the site (zenith up, via the parallactic angle); realistic lighting from NASA's
    // colour mosaic, camera-like exposure, and the colour a low Moon takes through the atmosphere.
    var geo = geoNow(W / 2, H / 2, W / 2 - 3);
    img.data.set(MoonMatch.renderRealistic(W, H, geo, S.map, { phaseAngle: i.phase_angle, illumination: i.illumination, altitude: i.alt > 0 ? i.alt : 45 }));
    x.putImageData(img, 0, 0);
  }

  // ---------- interactive map (orthographic globe) ----------
  var mc = $("mapc"), mx = mc.getContext("2d"), labels = [], dragging = false;
  function nameAr(fe) { return S.names.features[fe.name] || null; }
  function drawMap(fast) {
    if (!S.map || $("mapPane").hidden) return;
    var d = window.devicePixelRatio || 1, rect = mc.getBoundingClientRect(); mc.width = Math.round(rect.width * d); mc.height = Math.round(rect.height * d);
    var W = mc.width, H = mc.height, R = Math.min(W, H) / 2 * 0.9 * S.view.zoom, cx = W / 2, cy = H / 2;
    var tex = S.view.zoom >= 2.5 && S.map4k ? S.map4k : S.map;
    var step = fast ? 3 : 1, img = mx.createImageData(W, H), lat0 = S.view.lat * D2R, lon0 = S.view.lon, sun = S.info ? S.info.subsolar : null;
    for (var py = 0; py < H; py += step) for (var px = 0; px < W; px += step) {
      var xn = (px - cx) / R, yn = (cy - py) / R, rr = xn * xn + yn * yn; if (rr >= 1) continue;
      var z = Math.sqrt(1 - rr), lat = Math.asin(z * Math.sin(lat0) + yn * Math.cos(lat0)) / D2R, lon = lon0 + Math.atan2(xn, z * Math.cos(lat0) - yn * Math.sin(lat0)) / D2R;
      lon = ((lon + 540) % 360) - 180;
      var tx = Math.min(tex.w - 1, ((lon + 180) / 360 * tex.w) | 0), ty = Math.min(tex.h - 1, ((90 - lat) / 180 * tex.h) | 0), ti = 4 * (ty * tex.w + tx);
      var shade = 1; if (S.toggles.tonight && sun) { var ci = MoonMatch.incidence(lat, lon, sun), t = Math.max(0, Math.min(1, (ci + 0.035) / 0.085)); t = t * t * (3 - 2 * t); shade = 0.07 + t * (0.45 + 0.55 * Math.min(1, Math.max(0, ci) * 1.8)); }
      for (var sy = 0; sy < step && py + sy < H; sy++) for (var sx = 0; sx < step && px + sx < W; sx++) { var k = 4 * ((py + sy) * W + px + sx); img.data[k] = tex.rgba[ti] * shade; img.data[k + 1] = tex.rgba[ti + 1] * shade; img.data[k + 2] = tex.rgba[ti + 2] * shade; img.data[k + 3] = 255; }
    }
    mx.putImageData(img, 0, 0);
    labels = []; var placed = [];
    function project(la, lo) { var p = la * D2R, dl = (lo - lon0) * D2R, c = Math.sin(lat0) * Math.sin(p) + Math.cos(lat0) * Math.cos(p) * Math.cos(dl); if (c <= 0.05) return null; return { x: cx + R * Math.cos(p) * Math.sin(dl), y: cy - R * (Math.cos(lat0) * Math.sin(p) - Math.sin(lat0) * Math.cos(p) * Math.cos(dl)) }; }
    function put(text, q, color, o, bold) {
      mx.font = (bold ? "bold " : "") + (12 * d) + "px sans-serif"; var w = mx.measureText(text).width, b = { x0: q.x - w / 2 - 2, x1: q.x + w / 2 + 2, y0: q.y - 13 * d, y1: q.y + 3 * d };
      for (var i = 0; i < placed.length; i++) { var o2 = placed[i]; if (b.x0 < o2.x1 && b.x1 > o2.x0 && b.y0 < o2.y1 && b.y1 > o2.y0) return; }
      placed.push(b); mx.lineWidth = 3 * d; mx.strokeStyle = "rgba(0,0,0,.7)"; mx.textAlign = "center"; mx.strokeText(text, q.x, q.y); mx.fillStyle = color; mx.fillText(text, q.x, q.y); labels.push({ x: q.x, y: q.y, o: o });
    }
    if (S.toggles.landings) S.landings.forEach(function (l) { var lo = l.lon > 180 ? l.lon - 360 : l.lon, q = project(l.lat, lo); if (!q) return; mx.fillStyle = "#ff4d6d"; mx.beginPath(); mx.moveTo(q.x, q.y - 6 * d); mx.lineTo(q.x + 5 * d, q.y + 4 * d); mx.lineTo(q.x - 5 * d, q.y + 4 * d); mx.fill(); put(l.ar, { x: q.x, y: q.y - 8 * d }, "#ffb4c0", { kind: "landing", l: l }); });
    var minD = 300 / Math.pow(S.view.zoom, 1.6);
    S.feats.forEach(function (fe) {
      var isMare = fe.code === "ME" || fe.code === "OC" || fe.code === "SI" || fe.code === "LC" || fe.code === "PA", isSch = S.names.scholars.indexOf(fe.name) >= 0;
      var show = (S.toggles.maria && isMare && fe.diam_km > 150) || (S.toggles.scholars && isSch) || (S.toggles.craters && fe.code === "AA" && fe.diam_km >= minD) || (S.view.zoom >= 3 && !isMare && fe.diam_km >= minD * 1.5);
      if (!show) return; var q = project(fe.lat, fe.lon); if (!q) return;
      var ar = nameAr(fe); put(ar || fe.name, q, isSch ? "#ffd166" : isMare ? "#cfe6ff" : "#e8eef9", { kind: "feature", f: fe }, isMare);
    });
  }
  function featureCard(o) {
    var el = $("featCard"), h;
    if (o.kind === "landing") {
      var l = o.l; h = "<h2>" + esc(l.ar) + " <small>(" + esc(l.craft) + ")</small></h2><dl><dt>الجهة</dt><dd>" + esc(l.agency) + "</dd><dt>تاريخ الهبوط</dt><dd>" + esc(l.date) + "</dd><dt>الإحداثيات</dt><dd>" + f(l.lat, 4) + "°، " + f(l.lon > 180 ? l.lon - 360 : l.lon, 4) + "°</dd>" + (l.note_ar ? "<dt>ملاحظة</dt><dd>" + esc(l.note_ar) + "</dd>" : "") + "<dt>المصدر</dt><dd>NASA NSSDCA</dd></dl>";
    } else {
      var fe = o.f, ar = nameAr(fe), sch = S.names.scholars.indexOf(fe.name) >= 0;
      h = "<h2>" + esc(ar || fe.name) + "</h2><dl><dt>الاسم المعتمد (IAU)</dt><dd>" + esc(fe.name) + "</dd><dt>النوع</dt><dd>" + esc(S.names.types[fe.code] || fe.code) + "</dd><dt>القطر</dt><dd>" + (fe.diam_km ? f(fe.diam_km, fe.diam_km < 20 ? 1 : 0) + " كم" : "—") + "</dd>" +
        "<dt>الإحداثيات</dt><dd>" + f(fe.lat, 2) + "° " + (fe.lat >= 0 ? "شمالاً" : "جنوباً") + "، " + f(Math.abs(fe.lon), 2) + "° " + (fe.lon >= 0 ? "شرقاً" : "غرباً") + "</dd>" +
        (fe.origin ? "<dt>أصل التسمية</dt><dd dir=\"auto\">" + esc(fe.origin) + "</dd>" : "") + (sch ? "<dt></dt><dd>سُمّيت باسم عالم عربي أو مسلم وفق سجل الاتحاد الفلكي الدولي.</dd>" : "") +
        "<dt>المصدر</dt><dd>" + (fe.id ? "<a href=\"https://planetarynames.wr.usgs.gov/Feature/" + fe.id + "\" style=\"color:#7cc4ff\">Gazetteer of Planetary Nomenclature</a>" : "IAU/USGS") + "</dd></dl>";
      if (S.info) { var sv = MoonMatch.incidence(fe.lat, fe.lon, S.info.subsolar), vis = MoonMatch.incidence(fe.lat, fe.lon, S.info.libration); h += "<p class=\"sub-txt\">الآن: " + (vis > 0 ? "في الوجه المرئي من الأرض" : "في الجانب غير المرئي من الأرض") + " · " + (sv > 0 ? "مضاء بالشمس" : "في ليل القمر") + "</p>"; }
    }
    el.innerHTML = h; el.hidden = false;
  }
  var ptr = {}, drag = null, pinch = null;
  mc.addEventListener("pointerdown", function (e) { mc.setPointerCapture(e.pointerId); ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; drag = { x: e.clientX, y: e.clientY, lat: S.view.lat, lon: S.view.lon, moved: false }; var k = Object.keys(ptr); if (k.length === 2) { var a = ptr[k[0]], b = ptr[k[1]]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: S.view.zoom }; } });
  mc.addEventListener("pointermove", function (e) {
    if (!ptr[e.pointerId]) return; ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; var k = Object.keys(ptr);
    if (k.length === 2 && pinch) { var a = ptr[k[0]], b = ptr[k[1]]; setZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d); drag.moved = true; return; }
    if (!drag) return; var dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true; if (!drag.moved) return;
    var degPx = 180 / (mc.clientWidth * 0.9 * S.view.zoom * Math.PI / 2 * 2 / Math.PI);
    S.view.lon = ((drag.lon - dx * degPx + 540) % 360) - 180; S.view.lat = Math.max(-90, Math.min(90, drag.lat + dy * degPx)); dragging = true; drawMap(true);
  });
  function endPtr(e) {
    var was = drag && drag.moved; delete ptr[e.pointerId]; if (Object.keys(ptr).length < 2) pinch = null;
    if (!Object.keys(ptr).length) { if (dragging) { dragging = false; drawMap(false); } if (!was) { var r = mc.getBoundingClientRect(), d = window.devicePixelRatio || 1, x = (e.clientX - r.left) * d, y = (e.clientY - r.top) * d, best = null, bd = 30 * d; labels.forEach(function (l) { var dd = Math.hypot(l.x - x, l.y - y); if (dd < bd) { bd = dd; best = l; } }); if (best) featureCard(best.o); } drag = null; }
  }
  mc.addEventListener("pointerup", endPtr); mc.addEventListener("pointercancel", function (e) { delete ptr[e.pointerId]; drag = null; pinch = null; });
  function setZoom(z) {
    S.view.zoom = Math.max(1, Math.min(8, z));
    if (S.view.zoom >= 2.5 && !S.map4k && !S.loading4k) { S.loading4k = true; loadTexture("../data/moon/lroc_color_poles_4k.jpg").then(function (m) { S.map4k = m; drawMap(false); }).catch(function () {}); }
    drawMap(false);
  }
  $("zin").onclick = function () { setZoom(S.view.zoom * 1.5); }; $("zout").onclick = function () { setZoom(S.view.zoom / 1.5); };
  $("faceNow").onclick = function () { if (S.info) { S.view.lat = S.info.libration.lat; S.view.lon = S.info.libration.lon; } drawMap(false); };
  Array.prototype.forEach.call(document.querySelectorAll(".toggles button"), function (b) { b.onclick = function () { var k = b.getAttribute("data-t"); S.toggles[k] = !S.toggles[k]; b.setAttribute("aria-pressed", S.toggles[k]); drawMap(false); }; });

  // ---------- modes ----------
  function mode(m) {
    ["Cam", "Map", "Log"].forEach(function (k) { $("m" + k).setAttribute("aria-pressed", k === m); $(k.toLowerCase() + "Pane").hidden = k !== m; });
    if (m !== "Cam") stopCam();
    if (m === "Map") drawMap(false); if (m === "Log") renderLog();
  }
  $("mCam").onclick = function () { mode("Cam"); }; $("mMap").onclick = function () { mode("Map"); }; $("mLog").onclick = function () { mode("Log"); };

  // ---------- camera ----------
  function startCam(deviceId) {
    stopCam();
    var v = { width: { ideal: 4096 }, height: { ideal: 3072 } }; if (deviceId) v.deviceId = { exact: deviceId }; else v.facingMode = { ideal: "environment" };
    var video = $("video"); video.style.visibility = "hidden";
    $("camHint").textContent = "جارٍ تشغيل الكاميرا…"; $("camStart").textContent = "جارٍ التشغيل…"; $("camStart").disabled = true;
    // Shared starter: explicit play(), waits for real frames (8 s), clear messages, falls back to any camera.
    CameraStream.start(video, { constraints: { video: v, audio: false }, fallback: { video: { facingMode: { ideal: "environment" } }, audio: false }, timeoutMs: 8000 }).then(function (r) {
      S.stream = r.stream; S.track = r.track; video.style.visibility = "visible"; $("shoot").disabled = false; $("camStart").disabled = false; $("camStart").textContent = "إيقاف الكاميرا";
      S.unwatch = CameraStream.watch(r.stream, function (c) { S.stream = null; S.track = null; video.style.visibility = "hidden"; $("shoot").disabled = true; $("camStart").textContent = "إعادة المحاولة"; $("camHint").textContent = c.ar + " يمكنك أيضاً اختيار صورة من جهازك أدناه."; });
      var st = S.track && S.track.getSettings ? S.track.getSettings() : {};
      $("camHint").textContent = "وجّه الكاميرا إلى القمر. الدقة الحالية: " + (st.width || "?") + "×" + (st.height || "?") + ". خفّض التعريض إن ظهر القمر أبيض بلا تفاصيل.";
      return navigator.mediaDevices.enumerateDevices ? navigator.mediaDevices.enumerateDevices() : null;
    }).then(function (devs) {
      if (!devs) return; var sel = $("lens"), cur = sel.value; sel.innerHTML = "<option value=\"\">الكاميرا الخلفية الافتراضية</option>";
      CameraControls.lenses(devs).forEach(function (l) { var o = document.createElement("option"); o.value = l.deviceId; o.textContent = l.label + (l.kind !== "main" ? " (" + (l.kind === "tele" ? "مقرّبة" : "واسعة") + ")" : ""); sel.appendChild(o); });
      sel.value = cur; renderControls();
    }).catch(function (c) {
      $("camStart").disabled = false; $("camStart").textContent = c && c.retry === false ? "تشغيل الكاميرا" : "إعادة المحاولة";
      $("camHint").textContent = (c && c.ar ? c.ar : "تعذّر تشغيل الكاميرا.") + " يمكنك أيضاً اختيار صورة من جهازك أدناه.";
      stopGuide();
    });
  }
  function stopCam() { if (S.unwatch) { S.unwatch(); S.unwatch = null; } if (S.stream) { CameraStream.stop(S.stream); S.stream = null; S.track = null; $("shoot").disabled = true; $("camStart").textContent = "تشغيل الكاميرا"; } }
  $("camStart").onclick = function () { if (S.stream) { stopCam(); stopGuide(); } else { startGuide(); startCam($("lens").value); } };

  // ---------- guide towards the Moon (compass + motion sensors) ----------
  var G = { on: false, pose: null, iosOff: null, smoothAz: null, decl: 0, wmm: null, lockSince: null, abs: false, motion: null, raf: 0, last: "" };
  try { $("guideOn").checked = localStorage.getItem("marsed.moon.guide") !== "0"; } catch (e) {}
  $("guideOn").onchange = function () { try { localStorage.setItem("marsed.moon.guide", $("guideOn").checked ? "1" : "0"); } catch (e) {} if ($("guideOn").checked && S.stream) startGuide(); else if (!$("guideOn").checked) stopGuide(); };
  fetch("../vendor/wmm/2025/wmm-2025.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (m) { G.wmm = m; }).catch(function () {});
  function onOrient(e) {
    if (e.alpha === null || e.beta === null) return;
    var sa = (screen.orientation && screen.orientation.angle) || window.orientation || 0, off = 0;
    if (typeof e.webkitCompassHeading === "number" && isFinite(e.webkitCompassHeading)) {
      var io = DevicePose.iosOffset(e.alpha, e.beta, e.gamma, e.webkitCompassHeading); if (io !== null) G.iosOff = G.iosOff === null ? io : DevicePose.smoothAngle(G.iosOff + 180, io + 180, 0.1) - 180;
      G.abs = true; off = (G.iosOff || 0) + G.decl;
    } else if (e.absolute || e.type === "deviceorientationabsolute") { G.abs = true; off = G.decl; }
    var p = DevicePose.pose(e.alpha, e.beta, e.gamma, sa, off); if (!p) return;
    G.smoothAz = DevicePose.smoothAngle(G.smoothAz, p.az, 0.25); G.pose = { alt: p.alt, az: G.smoothAz, roll: p.roll };
  }
  function startGuide() {
    if (!$("guideOn").checked || G.on) return;
    // iOS asks for motion permission; it must be requested from the tap that starts the camera.
    var ask = typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function" ? DeviceOrientationEvent.requestPermission().catch(function () { return "denied"; }) : Promise.resolve("granted");
    G.on = true; G.motion = null; $("camwrap").classList.add("gon"); $("mGuide").hidden = false;
    ask.then(function (st) {
      G.motion = st === "granted";
      if (G.motion) { if ("ondeviceorientationabsolute" in window) window.addEventListener("deviceorientationabsolute", onOrient); else window.addEventListener("deviceorientation", onOrient); }
    });
    var d = G.wmm && S.place ? MagneticDeclination.compute(G.wmm, S.place.lat, S.place.lon, 0, new Date()) : null; G.decl = d ? d.declination_deg : 0;
    tick();
  }
  function stopGuide() {
    G.on = false; cancelAnimationFrame(G.raf); window.removeEventListener("deviceorientationabsolute", onOrient); window.removeEventListener("deviceorientation", onOrient);
    $("camwrap").classList.remove("gon"); $("mGuide").hidden = true; $("mArrow").hidden = true; $("mRing").classList.remove("lock"); G.last = "";
  }
  function guidePanel(main, sub, heading, targetAz) {
    var html = (heading !== null ? ArGuide.compassSvg(heading, targetAz) : "") + "<div><div class=\"gmain\">" + esc(main) + "</div>" + (sub ? "<div class=\"gsub\">" + esc(sub) + "</div>" : "") + "</div>";
    if (html !== G.last) { $("mGuide").innerHTML = html; G.last = html; }
  }
  function tick() {
    if (!G.on) return;
    G.raf = requestAnimationFrame(tick);
    // Moon position refreshed every 2 s (it moves ~0.01° per 2 s); the arrow follows the sensors every frame.
    if (S.obs && (!G.m || Date.now() - G.mT > 2000 || G.mObs !== S.obs)) { G.m = MoonAstro.info(new Date(), S.obs); G.mT = Date.now(); G.mObs = S.obs; G.rs = null; }
    var m = G.m, arrow = $("mArrow"), ring = $("mRing");
    if (!m) return;
    if (m.alt <= 0) { arrow.hidden = true; ring.classList.remove("lock"); if (!G.rs) G.rs = MoonAstro.riseSet(S.obs, new Date()); guidePanel("القمر تحت الأفق الآن", G.rs && G.rs.rise ? "يشرق الساعة " + t(G.rs.rise) + "." : "", null, null); return; }
    if (G.motion === false) { arrow.hidden = true; guidePanel("القمر جهة " + compass(m.az) + " على ارتفاع " + Math.round(m.alt) + "°", "لم يُسمح بحساسات الحركة، فلا يمكن توجيهك بالأسهم. فعّلها من إعدادات Safari ← «الحركة والاتجاه».", null, null); return; }
    if (!G.pose) { guidePanel("جارٍ قراءة البوصلة…", "أمسك الجوال أمامك والكاميرا الخلفية نحو السماء.", null, null); return; }
    var a = ArGuide.screenAim(G.pose, { alt: m.alt, az: m.az }, 5);
    if (a.action === "hold") {
      arrow.hidden = true; ring.classList.add("lock");
      if (!G.lockSince) { G.lockSince = Date.now(); if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) {} }
      guidePanel("القمر أمامك ✓ ثبّت الجوال", "قرّب بالزووم حتى يكبر القمر، وخفّض التعريض إن ظهر أبيض بلا تفاصيل، ثم اضغط «التقاط».", G.pose.az, m.az);
    } else {
      G.lockSince = null; ring.classList.remove("lock"); arrow.hidden = false;
      arrow.style.transform = "rotate(" + (a.angle * 180 / Math.PI).toFixed(1) + "deg) translateX(70px)";
      guidePanel(a.ar, "القمر جهة " + compass(m.az) + " على ارتفاع " + Math.round(m.alt) + "°" + (G.abs ? "" : " · جهازك لا يعطي اتجاه الشمال، فالاتجاه تقريبي") + ". البوصلة تقريبية؛ عندما يظهر القمر على الشاشة ضعه داخل الدائرة.", G.pose.az, m.az);
    }
  }
  $("lens").onchange = function () { if (S.stream) startCam($("lens").value); };
  function renderControls() {
    var tr = S.track, box = $("controls"); if (!tr) return;
    var caps = tr.getCapabilities ? tr.getCapabilities() : {}, set = tr.getSettings ? tr.getSettings() : {}, list = CameraControls.describe(caps, set), h = "";
    list.forEach(function (c) {
      if (!c.supported) { h += "<div><b style=\"font-size:13px\">" + c.ar + "</b> <span class=\"na\">— غير متاح في هذا المتصفح أو الجهاز</span></div>"; return; }
      if (c.id === "zoom") h += "<label>" + c.ar + " <span id=\"zv\">" + f(c.value || c.range.min, 1) + "×</span><input type=\"range\" data-c=\"zoom\" min=\"" + c.range.min + "\" max=\"" + c.range.max + "\" step=\"" + c.range.step + "\" value=\"" + (c.value || c.range.min) + "\"></label>";
      if (c.id === "focus") h += c.manual ? "<label>" + c.ar + " (يدوي — اسحب إلى أقصى مسافة للقمر)<input type=\"range\" data-c=\"focus\" min=\"" + c.range.min + "\" max=\"" + c.range.max + "\" step=\"" + c.range.step + "\" value=\"" + (c.value || c.range.max) + "\"></label>" : "<div class=\"sub-txt\">" + c.ar + ": تلقائي (" + esc(c.modes.join("، ")) + ")</div>";
      if (c.id === "exposure" && c.compensation) h += "<label>" + c.ar + " (خفّضه ليظهر سطح القمر)<input type=\"range\" data-c=\"exposure\" min=\"" + c.compensation.min + "\" max=\"" + c.compensation.max + "\" step=\"" + c.compensation.step + "\" value=\"" + (c.value || 0) + "\"></label>";
    });
    box.innerHTML = h;
    Array.prototype.forEach.call(box.querySelectorAll("input[type=range]"), function (inp) {
      inp.oninput = function () { var id = inp.getAttribute("data-c"), v = Number(inp.value), con = CameraControls.constraint(id, v); if (id === "zoom" && $("zv")) $("zv").textContent = f(v, 1) + "×"; tr.applyConstraints({ advanced: [con] }).catch(function () { $("camHint").textContent = "رفض الجهاز ضبط " + id + "."; }); };
    });
  }

  // ---------- capture & analysis ----------
  function grayFrom(img, maxSide) {
    var s = Math.min(1, maxSide / Math.max(img.width, img.height)), w = Math.round(img.width * s), h = Math.round(img.height * s), c = document.createElement("canvas"); c.width = w; c.height = h;
    var x = c.getContext("2d"); x.drawImage(img, 0, 0, w, h); var d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (var i = 0; i < g.length; i++) g[i] = d[4 * i] * 0.299 + d[4 * i + 1] * 0.587 + d[4 * i + 2] * 0.114;
    return { g: g, w: w, h: h, scale: s };
  }
  function thumb(img) { var c = document.createElement("canvas"), s = 240 / Math.max(img.width, img.height); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.8); }
  function handlePhoto(blob, takenAt, source, camera) {
    var url = URL.createObjectURL(blob), img = new Image();
    img.onload = function () {
      var info = MoonAstro.info(takenAt, S.obs), loc = $("withLoc").checked ? { lat: S.place.lat, lon: S.place.lon, name: S.place.name, approximate: !!S.place.approximate } : null;
      var rec = MoonPhotoLog.record({ info: info, takenAt: takenAt, location: loc, width: img.naturalWidth, height: img.naturalHeight, type: blob.type, source: source, bytes: blob.size, camera: camera });
      rec.thumb = thumb(img); rec.blob = blob;
      var gr = grayFrom(img, 900), res = MoonMatch.analyze(gr.g, gr.w, gr.h, info, S.map, { allowMirror: true }), vis = MoonMatch.visibleFeatures(res, gr.g, gr.w, gr.h, S.feats);
      rec.analysis = { ok: res.ok, level: res.level || "none", ncc: res.ncc || null, detail_ncc: res.detail_ncc || null, reasons: res.reasons || [], message_ar: res.message_ar, features: vis.slice(0, 30).map(function (v) { return v.name; }) };
      S.last = { rec: rec, img: img, res: res, vis: vis, scale: gr.scale };
      showResult(); MoonPhotoLog.put(rec).catch(function (e) { $("result").insertAdjacentHTML("beforeend", "<p class=\"sub-txt\" style=\"color:#ffb4a8\">تعذّر الحفظ في السجل: " + esc(e.message) + "</p>"); });
    };
    img.src = url;
  }
  function showResult() {
    var L = S.last, r = L.rec, res = L.res, box = $("result"), m = r.moon;
    box.hidden = false;
    box.innerHTML = "<h2>صورتك <span class=\"badge\">الأصل دون تعديل</span></h2><div class=\"photo\"><canvas id=\"pc\"></canvas></div>" +
      "<p class=\"sub-txt\">" + dt(r.taken_at) + " · " + r.image.width + "×" + r.image.height + " · " + esc(r.image.source) + (r.location ? " · مع الموقع" : " · بلا موقع") + "</p>" +
      "<p class=\"sub-txt\">وقت التصوير: " + m.phase_ar + "، إضاءة " + Math.round(m.illumination * 100) + "٪، عمر " + f(m.age_days) + " يوم، المسافة " + m.dist_km.toLocaleString("en") + " كم، القطر الظاهري " + f(m.diam_arcmin) + "′، الارتفاع " + f(m.alt, 0) + "° نحو " + compass(m.az) + ".</p>" +
      "<p><span class=\"badge " + (res.level || "none") + "\">" + esc(res.message_ar) + "</span>" + (res.ncc !== undefined ? " <small class=\"sub-txt\">التشابه " + f(res.ncc, 2) + " · تطابق التفاصيل " + f(res.detail_ncc, 2) + "</small>" : "") + "</p>" +
      (m.alt < -1 ? "<p class=\"sub-txt\" style=\"color:#f0c35b\">تنبيه: حسب الوقت وموقع الحساب كان القمر تحت الأفق (" + f(m.alt, 0) + "°). تحقق من وقت الصورة أو من الموقع؛ قد يكون وقت الملف غير وقت التصوير.</p>" : "") +
      ((res.reasons || []).length ? "<ul class=\"sub-txt\">" + res.reasons.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
      ((res.advice_ar || []).length ? "<div class=\"advice\"><b>للحصول على صورة تصلح للمطابقة:</b><ol>" + res.advice_ar.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ol></div>" : "") +
      (L.vis.length ? "<p class=\"sub-txt\"><b>معالم يُرجّح ظهورها في صورتك</b> (مضاءة وفي الإطار وحجمها ≥ 6 بكسل وساطعة في الصورة): " + L.vis.slice(0, 25).map(function (v) { return esc(S.names.features[v.name] || v.name); }).join("، ") + (L.vis.length > 25 ? " … و" + (L.vis.length - 25) + " غيرها" : "") + "</p><label class=\"sub-txt\"><input type=\"checkbox\" id=\"ovl\" checked> عرض الأسماء على الصورة (تراكب محسوب، ليس جزءاً من الصورة)</label>" : "<p class=\"sub-txt\">لم تُعرض أسماء معالم: " + (res.ok ? "دقة الصورة لا تكفي لتمييز المعالم." : "لا توجد مطابقة موثوقة.") + "</p>") +
      "<div class=\"row\" style=\"margin-top:8px\"><button type=\"button\" id=\"shareBtn\">مشاركة الصورة مع معلوماتها</button></div>";
    drawResult(); if ($("ovl")) $("ovl").onchange = drawResult;
    $("shareBtn").onclick = function () { share(r); };
  }
  function drawResult() {
    var L = S.last, c = $("pc"), img = L.img, s = Math.min(1, 1600 / img.naturalWidth); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    var x = c.getContext("2d"); x.drawImage(img, 0, 0, c.width, c.height);
    if (!$("ovl") || !$("ovl").checked || !L.res.ok) return;
    var k = c.width / (img.naturalWidth * L.scale), d = L.res.disk;
    x.strokeStyle = "rgba(124,196,255,.6)"; x.lineWidth = 1.5; x.beginPath(); x.arc(d.cx * k, d.cy * k, d.r * k, 0, 7); x.stroke();
    x.font = Math.max(11, Math.round(c.width / 70)) + "px sans-serif"; x.textAlign = "center";
    var placed = [];
    L.vis.slice(0, 25).forEach(function (v) { var px = v.x * k, py = v.y * k, txt = S.names.features[v.name] || v.name, w = x.measureText(txt).width, b = { x0: px - w / 2, x1: px + w / 2, y0: py - 14, y1: py + 2 };
      if (placed.some(function (o) { return b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0; })) return; placed.push(b);
      x.fillStyle = "#ffd166"; x.beginPath(); x.arc(px, py, 2.5, 0, 7); x.fill(); x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,.75)"; x.strokeText(txt, px, py - 5); x.fillStyle = "#fff"; x.fillText(txt, px, py - 5); });
  }
  function share(r) {
    var text = MoonPhotoLog.shareText(r), file = r.blob ? new File([r.blob], "moon-" + r.taken_at.slice(0, 16).replace(/[:T]/g, "-") + ".jpg", { type: r.blob.type || "image/jpeg" }) : null;
    if (navigator.share && file && navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], text: text, title: "صورة القمر" }).catch(function () {});
    if (navigator.share) return navigator.share({ text: text, title: "صورة القمر" }).catch(function () {});
    if (file) { var a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); }
    try { navigator.clipboard.writeText(text); } catch (e) {}
  }
  $("shoot").onclick = function () {
    var tr = S.track; if (!tr) return; var when = new Date(), st = tr.getSettings ? tr.getSettings() : {}, cam = { label: tr.label || null, width: st.width || null, height: st.height || null, zoom: st.zoom || null, deviceId: st.deviceId ? "set" : null };
    if (typeof ImageCapture !== "undefined") {
      new ImageCapture(tr).takePhoto().then(function (blob) { handlePhoto(blob, when, "دقة المستشعر الكاملة (ImageCapture)", cam); })
        .catch(function () { frameBlob(when, cam); });
    } else frameBlob(when, cam);
  };
  function frameBlob(when, cam) {
    var v = $("video"), c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0);
    c.toBlob(function (b) { handlePhoto(b, when, "إطار من بث الفيديو بدقة " + c.width + "×" + c.height + " (المتصفح لا يتيح التقاط الصورة الأصلية؛ لأفضل جودة صوّر بتطبيق الكاميرا ثم اختر الصورة)", cam); }, "image/jpeg", 0.95);
  }
  $("file").onchange = function () {
    var fl = $("file").files[0]; if (!fl) return;
    // The file's own time is the best available capture time in the browser (EXIF is not parsed).
    handlePhoto(fl, new Date(fl.lastModified || Date.now()), "صورة من الجهاز (" + (fl.name || "") + ") — الوقت من تاريخ الملف", null);
  };

  // ---------- log ----------
  function renderLog() {
    MoonPhotoLog.list().then(function (recs) {
      recs.sort(function (a, b) { return a.taken_at < b.taken_at ? 1 : -1; }); S.logRecs = recs;
      $("logList").innerHTML = recs.length ? "" : "<p class=\"sub-txt\">لا توجد صور محفوظة بعد.</p>";
      recs.forEach(function (r) {
        var d = document.createElement("div"); d.className = "item";
        d.innerHTML = "<img alt=\"\" src=\"" + r.thumb + "\"><div>" + dt(r.taken_at) + "</div><div class=\"sub-txt\">" + r.moon.phase_ar + " · " + Math.round(r.moon.illumination * 100) + "٪ · " + f(r.moon.diam_arcmin) + "′</div><div class=\"sub-txt\">" + (r.analysis ? esc(r.analysis.message_ar || "") : "") + "</div><div class=\"acts\"><button type=\"button\" data-a=\"cmp\">مقارنة</button><button type=\"button\" data-a=\"share\">مشاركة</button><button type=\"button\" data-a=\"del\">حذف</button></div>";
        d.querySelector("[data-a=cmp]").onclick = function () { S.cmp = S.cmp.filter(function (x) { return x.id !== r.id; }).concat([r]).slice(-2); renderCmp(); };
        d.querySelector("[data-a=share]").onclick = function () { share(r); };
        d.querySelector("[data-a=del]").onclick = function () { if (window.confirm("حذف هذه الصورة من السجل على هذا الجهاز؟")) MoonPhotoLog.remove(r.id).then(renderLog); };
        $("logList").appendChild(d);
      });
      var tr = MoonPhotoLog.trend(recs);
      $("trendBox").innerHTML = tr.length ? "<table><tr><th>التاريخ</th><th>الطور</th><th>الإضاءة</th><th>القطر الظاهري</th><th>المسافة</th><th>الارتفاع</th></tr>" + tr.map(function (x) { return "<tr><td>" + dt(x.taken_at) + "</td><td>" + x.phase_ar + "</td><td>" + Math.round(x.illumination * 100) + "٪</td><td>" + f(x.diam_arcmin) + "′</td><td>" + x.dist_km.toLocaleString("en") + " كم</td><td>" + f(x.alt, 0) + "°</td></tr>"; }).join("") + "</table>" : "<p class=\"sub-txt\">يظهر السجل بعد حفظ صور.</p>";
    }).catch(function (e) { $("logList").innerHTML = "<p class=\"sub-txt\" style=\"color:#ffb4a8\">تعذّر فتح السجل: " + esc(e.message) + "</p>"; });
  }
  function renderCmp() {
    var b = $("cmpBox"); if (S.cmp.length < 2) { b.hidden = false; b.innerHTML = "<p class=\"sub-txt\">اختر صورة ثانية للمقارنة.</p>"; return; }
    var a = S.cmp[0], c = S.cmp[1]; if (a.taken_at > c.taken_at) { var t2 = a; a = c; c = t2; }
    var k = MoonPhotoLog.compare(a, c);
    b.hidden = false; b.innerHTML = "<div class=\"cmp\"><div><img alt=\"\" src=\"" + a.thumb + "\"><div class=\"sub-txt\">" + dt(a.taken_at) + "<br>" + a.moon.phase_ar + " · " + f(a.moon.diam_arcmin) + "′</div></div><div><img alt=\"\" src=\"" + c.thumb + "\"><div class=\"sub-txt\">" + dt(c.taken_at) + "<br>" + c.moon.phase_ar + " · " + f(c.moon.diam_arcmin) + "′</div></div></div>" +
      "<p class=\"sub-txt\">الفارق " + f(k.days, 1) + " يوم · تغيّر الإضاءة " + (k.d_illumination >= 0 ? "+" : "") + Math.round(k.d_illumination * 100) + " نقطة · القطر الظاهري " + (k.d_diam_pct >= 0 ? "+" : "") + f(k.d_diam_pct, 1) + "٪ (المسافة " + (k.d_dist_km >= 0 ? "+" : "") + k.d_dist_km.toLocaleString("en") + " كم). القيم محسوبة لوقت كل صورة.</p>";
  }

  // ---------- boot ----------
  function getJson(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  Promise.all([getJson("../data/moon/features.json"), getJson("../config/moon-names-ar.json"), getJson("../config/moon-landings.json"), loadTexture("../data/moon/lroc_color_poles_2k.jpg")])
    .then(function (r) {
      var c = r[0].columns; S.feats = r[0].features.map(function (row) { var o = {}; c.forEach(function (k, i) { o[k] = row[i]; }); return o; });
      S.names = r[1]; S.landings = r[2].landings; S.map = r[3];
      return choosePlace();
    }).then(function () { if (S.info) { S.view.lat = S.info.libration.lat; S.view.lon = S.info.libration.lon; } drawPhase(); })
    .catch(function (e) { status("تعذّر تحميل بيانات القمر: " + (e && e.message ? e.message : e) + ". تحقق من الاتصال ثم أعد التحميل.", true); });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () {});
  window.MoonApp = { S: S, handlePhoto: handlePhoto, drawMap: drawMap, featureCard: featureCard };
})();
