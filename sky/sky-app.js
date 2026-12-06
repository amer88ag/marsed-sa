// دليل السماء — page logic. All astronomy is computed locally by SkyEngine (no network needed after
// the catalogue is cached). Cloud cover is an optional network extra.
(function () {
  "use strict";
  var E = SkyEngine, $ = function (id) { return document.getElementById(id); };
  var D2R = Math.PI / 180;
  var S = {
    stars: [], cons: [], names: null, wmm: null, index: null,
    obs: null, place: null, live: true, date: new Date(), bortle: 5, cloud: null, cloudFor: null,
    view: { alt0: 90, az0: 180, zoom: 1 }, toggles: { lines: true, conNames: true, names: true, faint: false, path: false },
    sel: null, frame: null, hor: [], planets: [], moon: null, sun: null, cond: null, list: "now", here: null,
  };
  var TZ_FMT = { hour: "2-digit", minute: "2-digit", hour12: false };
  function t(d) { return d ? new Date(d).toLocaleTimeString("ar-SA-u-nu-latn-ca-gregory", TZ_FMT) : "—"; }
  function dt(d) { return d ? new Date(d).toLocaleString("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false }) : "—"; }
  function f1(x, n) { return x === null || x === undefined || !isFinite(x) ? "—" : Number(x).toFixed(n === undefined ? 1 : n); }
  function status(msg, err) { $("status").textContent = msg; $("status").classList.toggle("error", !!err); }
  function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  // ---------- places ----------
  var places = {};
  (function () {
    var sel = $("place"), o = document.createElement("option");
    o.value = MyLocation.KEY; o.textContent = "📍 موقعي الحالي (GPS)"; sel.appendChild(o);
    [["منطقة عسير", CityRegistry.placesFor("asir")], ["مدن المملكة", CityRegistry.placesFor("dashboard")]].forEach(function (g) {
      var og = document.createElement("optgroup"); og.label = g[0];
      Object.keys(g[1]).forEach(function (k) { if (places[k]) return; places[k] = g[1][k]; var op = document.createElement("option"); op.value = k; op.textContent = g[1][k].name; og.appendChild(op); });
      sel.appendChild(og);
    });
    var mo = document.createElement("option"); mo.value = "manual"; mo.textContent = "إحداثيات يدوية"; mo.hidden = true; sel.appendChild(mo);
    for (var b = 1; b <= 9; b++) { var ob = document.createElement("option"); ob.value = b; ob.textContent = b + " — " + E.BORTLE[b].ar + " (حد الرؤية ≈ " + E.BORTLE[b].nelm + ")"; $("bortle").appendChild(ob); }
    var saved = null, savedB = null; try { saved = localStorage.getItem("marsed.sky.place"); savedB = localStorage.getItem("marsed.sky.bortle"); } catch (e) {}
    sel.value = saved && saved !== MyLocation.KEY && places[saved] ? saved : (places.abha ? "abha" : Object.keys(places)[0]);
    S.bortle = savedB && E.BORTLE[savedB] ? Number(savedB) : 5; $("bortle").value = S.bortle;
  })();

  function setObserver(p) {
    S.place = p; S.obs = E.observer(p.lat, p.lon, p.elev || 0); S.cloud = null; S.cloudFor = null;
    var d = S.wmm ? MagneticDeclination.compute(S.wmm, p.lat, p.lon, 0, new Date()) : null;
    S.decl = d ? d.declination_deg : 0; S.declValid = !!(d && d.valid);
    refresh(true); fetchCloud();
  }
  function choosePlace() {
    var v = $("place").value;
    try { if (v !== "manual") localStorage.setItem("marsed.sky.place", v); } catch (e) {}
    if (v === MyLocation.KEY) {
      status("جارٍ تحديد موقعك… سيطلب المتصفح الإذن.");
      return MyLocation.request().then(function (p) { p.name = MyLocation.label(p, places); setObserver(p); })
        .catch(function (err) { $("place").value = places.abha ? "abha" : Object.keys(places)[0]; setObserver(places[$("place").value]); status(err.message + " استُخدمت مدينة بدلاً منه.", true); });
    }
    if (places[v]) setObserver(Object.assign({}, places[v]));
    return Promise.resolve();
  }
  $("place").addEventListener("change", choosePlace);
  $("mApply").addEventListener("click", function () {
    var la = parseFloat($("mLat").value), lo = parseFloat($("mLon").value);
    if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) { status("أدخل خط عرض بين −90 و90 وخط طول بين −180 و180.", true); return; }
    $("place").value = "manual"; setObserver({ name: "إحداثيات يدوية (" + la.toFixed(3) + "°، " + lo.toFixed(3) + "°)", lat: la, lon: lo });
  });
  $("bortle").addEventListener("change", function () { S.bortle = Number($("bortle").value); try { localStorage.setItem("marsed.sky.bortle", S.bortle); } catch (e) {} refresh(true); });

  // ---------- time ----------
  function localInput(d) { var z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); }
  $("when").value = localInput(new Date());
  $("when").addEventListener("change", function () { var d = new Date($("when").value); if (isNaN(d)) return; S.live = false; $("nowBtn").setAttribute("aria-pressed", "false"); S.date = d; refresh(true); });
  $("nowBtn").addEventListener("click", function () { S.live = true; $("nowBtn").setAttribute("aria-pressed", "true"); S.date = new Date(); $("when").value = localInput(S.date); refresh(true); });
  setInterval(function () { if (S.live && S.obs) { S.date = new Date(); $("when").value = localInput(S.date); refresh(false); } }, 30000);

  // ---------- clouds (optional network) ----------
  function fetchCloud() {
    if (!S.place || typeof HttpClient === "undefined" || !$("cloudOptIn").checked) return;
    var lat = MyLocation.round1(S.place.lat), lon = MyLocation.round1(S.place.lon);
    var key = lat.toFixed(1) + "," + lon.toFixed(1);
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat.toFixed(1) + "&longitude=" + lon.toFixed(1) + "&current=cloud_cover&timezone=auto";
    HttpClient.request(url, { timeoutMs: 12000 }).then(function (p) {
      if (!$("cloudOptIn").checked || !S.place || key !== MyLocation.round1(S.place.lat).toFixed(1) + "," + MyLocation.round1(S.place.lon).toFixed(1)) return;
      var c = p && p.current ? p.current.cloud_cover : null;
      if (c !== null && c !== undefined && isFinite(c)) { S.cloud = c; S.cloudFor = p.current.time; refresh(true); }
    }).catch(function () { S.cloud = null; renderCond(); });
  }

  $("cloudOptIn").addEventListener("change", function () {
    S.cloud = null; S.cloudFor = null;
    if (this.checked) fetchCloud();
    else { renderCond(); refresh(true); }
  });

  // ---------- computation ----------
  function compute() {
    S.frame = E.frame(S.date, S.obs);
    S.hor = S.stars.map(function (s) { return E.starHorizontal(S.frame, s); });
    S.planets = E.planets(S.frame); S.moon = E.moon(S.frame); S.sun = E.sun(S.frame);
    S.cond = E.skyConditions({ bortle: S.bortle, sunAlt: S.sun.alt, moon: S.moon, cloud: S.cloud });
  }
  function refresh(full) {
    if (!S.obs || !S.stars.length) return;
    compute(); renderCond(); draw();
    if (S.sel) renderCard();
    if (full || S.list === "now") renderList();
    status("موقع الرصد: " + S.place.name + " · " + dt(S.date) + (S.live ? " (يتحدث كل 30 ثانية)" : " (وقت محدد يدوياً)"));
  }
  function renderCond() {
    if (!S.cond) return;
    var c = S.cond, phase = { day: "نهار", civil: "شفق مدني", nautical: "شفق بحري", astronomical: "شفق فلكي", night: "ليل مظلم" }[c.phase];
    var parts = ["السماء: " + phase, "حد الرؤية المقدّر: قدر " + f1(c.limit_mag), "القمر: " + S.moon.phase_ar + " " + Math.round(S.moon.illumination * 100) + "٪" + (S.moon.alt > 0 ? " (فوق الأفق)" : " (تحت الأفق)"),
      S.cloud === null ? ($("cloudOptIn").checked ? "الغيوم: غير متاحة الآن" : "الغيوم: غير مفعّلة (اختياري)") : "الغيوم الآن: " + Math.round(S.cloud) + "٪ (نموذج Open-Meteo)", "الانحراف المغناطيسي: " + f1(S.decl) + "°" + (S.decl >= 0 ? " شرقاً" : " غرباً")];
    $("cond").innerHTML = parts.map(function (p) { return "<span>" + esc(p) + "</span>"; }).join("") + (c.notes.length ? "<span>" + esc(c.notes.join(" · ")) + "</span>" : "");
  }

  // ---------- object helpers ----------
  function starObj(i) { var s = S.stars[i], h = S.hor[i]; return { kind: "star", i: i, s: s, alt: h.alt, az: h.az, mag: s.mag }; }
  function objName(o) {
    if (o.kind === "star") return E.arabicName(o.s, S.names).text;
    if (o.kind === "planet") return o.p.name_ar; if (o.kind === "moon") return "القمر"; return "الشمس";
  }
  function current(o) { // refresh alt/az for selected object
    if (!o) return null;
    if (o.kind === "star") return starObj(o.i);
    if (o.kind === "planet") { var p = S.planets.filter(function (x) { return x.id === o.p.id; })[0]; return { kind: "planet", p: p, alt: p.alt, az: p.az, mag: p.mag }; }
    if (o.kind === "moon") return { kind: "moon", alt: S.moon.alt, az: S.moon.az, mag: S.moon.mag };
    return { kind: "sun", alt: S.sun.alt, az: S.sun.az, mag: -26.7 };
  }

  // ---------- 2D sky map ----------
  var cv = $("sky"), cx = cv.getContext("2d"), pts = [];
  function size() { var r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1; cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); return d; }
  function proj(alt, az) {
    var p = E.stereo(alt, az, S.view.alt0, S.view.az0); if (!p) return null;
    var W = cv.width, H = cv.height, R = Math.min(W, H) / 2 * 0.86 * S.view.zoom / 2;
    return { x: W / 2 + p.x * R, y: H / 2 - p.y * R };
  }
  var labels = [];
  function label(text, x, y, font, color, d) {
    cx.font = font; var w = cx.measureText(text).width, h = 13 * d, r = { x0: x - w / 2 - 2 * d, x1: x + w / 2 + 2 * d, y0: y - h, y1: y + 3 * d };
    for (var i = 0; i < labels.length; i++) { var o = labels[i]; if (r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0) return false; }
    labels.push(r); cx.fillStyle = color; cx.textAlign = "center"; cx.fillText(text, x, y); return true;
  }
  var SPEC = { O: "#9bb0ff", B: "#aabfff", A: "#cad7ff", F: "#f8f7ff", G: "#fff4ea", K: "#ffd2a1", M: "#ffad6b" };
  function draw() {
    if (!S.frame || $("mapPane").hidden) return;
    var d = size(), W = cv.width, H = cv.height, Z = S.view.zoom; pts = []; labels = [];
    cx.fillStyle = "#0b1426"; cx.fillRect(0, 0, W, H);
    // Sky region inside the projected horizon.
    var sky = S.sun.alt > -0.83 ? "#1c3f75" : S.sun.alt > -6 ? "#13284f" : S.sun.alt > -12 ? "#0b1835" : "#040914";
    cx.beginPath(); var first = true;
    for (var a = 0; a <= 360; a += 2) { var q = proj(0, a); if (!q) { continue; } if (first) { cx.moveTo(q.x, q.y); first = false; } else cx.lineTo(q.x, q.y); }
    cx.closePath(); cx.fillStyle = sky; cx.fill(); cx.strokeStyle = "rgba(127,209,174,.55)"; cx.lineWidth = 1.5 * d; cx.stroke();
    // Altitude rings 30°/60°.
    cx.strokeStyle = "rgba(255,255,255,.07)"; cx.lineWidth = d;
    [30, 60].forEach(function (al) { cx.beginPath(); var f = true; for (var a = 0; a <= 360; a += 4) { var q = proj(al, a); if (!q) { f = true; continue; } if (f) { cx.moveTo(q.x, q.y); f = false; } else cx.lineTo(q.x, q.y); } cx.stroke(); });
    // Constellation lines.
    if (S.toggles.lines || S.toggles.conNames) {
      S.cons.forEach(function (c) {
        if (S.toggles.lines) {
          cx.strokeStyle = "rgba(124,196,255,.35)"; cx.lineWidth = 1 * d;
          c.lines.forEach(function (seg) {
            cx.beginPath(); var f = true;
            seg.forEach(function (pt) { var h = E.horizontalFromVector(S.frame, E.raDecVector(pt[0], pt[1])), q = h.alt > -2 ? proj(h.alt, h.az) : null; if (!q) { f = true; return; } if (f) { cx.moveTo(q.x, q.y); f = false; } else cx.lineTo(q.x, q.y); });
            cx.stroke();
          });
        }

      });
    }
    // Stars.
    var lim = S.toggles.faint ? 6.5 : Math.min(6.5, Math.max(S.cond.limit_mag, 3.5));
    for (var i = 0; i < S.stars.length; i++) {
      var s = S.stars[i], h = S.hor[i]; if (h.alt < 0 || s.mag > lim) continue;
      var q = proj(h.alt, h.az); if (!q || q.x < -5 || q.y < -5 || q.x > W + 5 || q.y > H + 5) continue;
      var r = Math.max(0.55, (lim + 1 - s.mag) * 0.5) * d * Math.sqrt(Z);
      var vis = E.visibility(s.mag, h.alt, S.cond);
      cx.globalAlpha = vis.id === "visible" ? 1 : vis.id === "marginal" ? 0.8 : 0.45;
      var ci = E.colorInfo(s); cx.fillStyle = (ci && SPEC[ci.cls]) || "#fff"; cx.beginPath(); cx.arc(q.x, q.y, r, 0, 2 * Math.PI); cx.fill();
      cx.globalAlpha = 1;
      pts.push({ x: q.x, y: q.y, o: { kind: "star", i: i }, r: r });
      // Stars are sorted by brightness, so brighter names win label space.
      if (S.toggles.names && s.mag < (Z < 1.6 ? 1.3 : Z < 3 ? 2.5 : 3.8) && (s.name_ar || Z >= 3))
        label(E.arabicName(s, S.names).text, q.x, q.y - r - 3 * d, (11 * d) + "px sans-serif", "rgba(238,243,251,.88)", d);
    }
    // Planets, Moon, Sun.
    S.planets.forEach(function (p) {
      if (p.alt < 0) return; var q = proj(p.alt, p.az); if (!q) return;
      var faintP = p.mag === null || p.mag > S.cond.limit_mag;
      cx.globalAlpha = faintP ? 0.45 : 1;
      cx.save(); cx.translate(q.x, q.y); cx.rotate(Math.PI / 4); cx.fillStyle = "#ffcf5a"; cx.strokeStyle = "#7a4c00"; cx.lineWidth = d; var ps = (faintP ? 3 : 4.5) * d; cx.fillRect(-ps, -ps, 2 * ps, 2 * ps); cx.strokeRect(-ps, -ps, 2 * ps, 2 * ps); cx.restore();
      label(p.name_ar, q.x, q.y + 17 * d, "bold " + (12 * d) + "px sans-serif", "#ffcf5a", d);
      cx.globalAlpha = 1;
      pts.push({ x: q.x, y: q.y, o: { kind: "planet", p: p }, r: 8 * d });
    });
    if (S.moon.alt > -1) { var mq = proj(S.moon.alt, S.moon.az); if (mq) { drawMoon(mq.x, mq.y, 9 * d, S.moon.illumination, S.moon.phase_deg); cx.fillStyle = "#f3ead2"; cx.font = (12 * d) + "px sans-serif"; cx.textAlign = "center"; cx.fillText("القمر", mq.x, mq.y + 22 * d); pts.push({ x: mq.x, y: mq.y, o: { kind: "moon" }, r: 12 * d }); } }
    if (S.sun.alt > -1) { var sq = proj(S.sun.alt, S.sun.az); if (sq) { cx.fillStyle = "#ffd166"; cx.beginPath(); cx.arc(sq.x, sq.y, 10 * d, 0, 7); cx.fill(); pts.push({ x: sq.x, y: sq.y, o: { kind: "sun" }, r: 12 * d }); } }
    if (S.toggles.conNames) S.cons.forEach(function (c) {
      if (!c.ar) return; var h = E.horizontalFromVector(S.frame, E.raDecVector(c.label[0], c.label[1]));
      if (h.alt > 5) { var q = proj(h.alt, h.az); if (q) label(c.ar, q.x, q.y, (10.5 * d) + "px sans-serif", "rgba(124,196,255,.7)", d); }
    });
    // Cardinal points on the horizon.
    cx.fillStyle = "#7fd1ae"; cx.font = "bold " + (13 * d) + "px sans-serif"; cx.textAlign = "center";
    [[0, "ش"], [90, "ق"], [180, "ج"], [270, "غ"]].forEach(function (c) { var q = proj(3, c[0]); if (q && q.x > 8 * d && q.y > 12 * d && q.x < W - 8 * d && q.y < H - 4 * d) { cx.fillStyle = "#7fd1ae"; cx.font = "bold " + (14 * d) + "px sans-serif"; cx.textAlign = "center"; cx.fillText(c[1], q.x, q.y + 5 * d); } });
    // Selection and path.
    var o = current(S.sel);
    if (o) {
      if (S.toggles.path && o.kind === "star") drawPath(o, d);
      var q2 = o.alt > -1 ? proj(o.alt, o.az) : null;
      if (q2) { cx.strokeStyle = "#ff4d6d"; cx.lineWidth = 2 * d; cx.beginPath(); cx.arc(q2.x, q2.y, 14 * d, 0, 7); cx.stroke(); }
    }
  }
  function drawMoon(x, y, r, ill, phaseDeg) {
    cx.fillStyle = "#2a3557"; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
    cx.fillStyle = "#f3ead2"; cx.beginPath();
    var waxing = phaseDeg < 180, rx = Math.abs(1 - 2 * ill) * r;
    cx.arc(x, y, r, -Math.PI / 2, Math.PI / 2, !waxing);
    cx.ellipse(x, y, Math.max(0.01, rx), r, 0, Math.PI / 2, -Math.PI / 2, (ill > 0.5) === waxing ? true : false);
    cx.fill();
  }
  var pathCache = null;
  function drawPath(o, d) {
    var key = o.i + "|" + S.place.lat + "|" + S.date.toDateString();
    if (!pathCache || pathCache.key !== key) {
      var nw = E.nightWindow(S.obs, new Date(S.date.getTime() - 12 * 3600000));
      var from = nw.sunset ? new Date(nw.sunset) : S.date, to = nw.sunrise ? new Date(nw.sunrise) : new Date(from.getTime() + 12 * 3600000);
      pathCache = { key: key, pts: E.path(S.stars[o.i], S.obs, from, to, 20) };
    }
    cx.strokeStyle = "rgba(255,77,109,.6)"; cx.setLineDash([5 * d, 5 * d]); cx.lineWidth = 1.5 * d; cx.beginPath(); var f = true;
    pathCache.pts.forEach(function (p) { var q = p.alt > -1 ? proj(p.alt, p.az) : null; if (!q) { f = true; return; } if (f) { cx.moveTo(q.x, q.y); f = false; } else cx.lineTo(q.x, q.y); });
    cx.stroke(); cx.setLineDash([]);
    cx.fillStyle = "rgba(255,180,190,.9)"; cx.font = (10 * d) + "px sans-serif";
    pathCache.pts.forEach(function (p, k) { if (k % 6 || p.alt < 0) return; var q = proj(p.alt, p.az); if (q) cx.fillText(t(p.time), q.x, q.y - 6 * d); });
  }

  // Pan / zoom / tap.
  var ptrs = {}, drag = null, pinch = null;
  cv.addEventListener("pointerdown", function (e) { cv.setPointerCapture(e.pointerId); ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; drag = { x: e.clientX, y: e.clientY, alt0: S.view.alt0, az0: S.view.az0, moved: false }; var k = Object.keys(ptrs); if (k.length === 2) { var a = ptrs[k[0]], b = ptrs[k[1]]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: S.view.zoom }; } });
  cv.addEventListener("pointermove", function (e) {
    if (!ptrs[e.pointerId]) return; ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var k = Object.keys(ptrs);
    if (k.length === 2 && pinch) { var a = ptrs[k[0]], b = ptrs[k[1]]; S.view.zoom = Math.max(1, Math.min(8, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d)); drag.moved = true; draw(); return; }
    if (!drag) return; var dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true; if (!drag.moved) return;
    var degPerPx = 180 / (Math.min(cv.clientWidth, cv.clientHeight) * S.view.zoom);
    S.view.az0 = ((drag.az0 + dx * degPerPx) % 360 + 360) % 360; S.view.alt0 = Math.max(0, Math.min(90, drag.alt0 + dy * degPerPx)); draw();
  });
  function up(e) {
    var wasDrag = drag && drag.moved; delete ptrs[e.pointerId]; if (Object.keys(ptrs).length < 2) pinch = null;
    if (!Object.keys(ptrs).length) { if (!wasDrag) tap(e); drag = null; }
  }
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", function (e) { delete ptrs[e.pointerId]; drag = null; pinch = null; });
  cv.addEventListener("wheel", function (e) { e.preventDefault(); S.view.zoom = Math.max(1, Math.min(8, S.view.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); draw(); }, { passive: false });
  function tap(e) {
    var r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1, x = (e.clientX - r.left) * d, y = (e.clientY - r.top) * d, best = null, bd = 26 * d;
    pts.forEach(function (p) { var dd = Math.hypot(p.x - x, p.y - y) - p.r * 0.5; if (dd < bd) { bd = dd; best = p; } });
    if (best) select(best.o, false);
  }
  $("zin").onclick = function () { S.view.zoom = Math.min(8, S.view.zoom * 1.4); draw(); };
  $("zout").onclick = function () { S.view.zoom = Math.max(1, S.view.zoom / 1.4); draw(); };
  $("zreset").onclick = function () { S.view = { alt0: 90, az0: 180, zoom: 1 }; draw(); };
  Array.prototype.forEach.call(document.querySelectorAll(".toggles button"), function (b) { b.onclick = function () { var k = b.getAttribute("data-t"); S.toggles[k] = !S.toggles[k]; b.setAttribute("aria-pressed", S.toggles[k]); draw(); }; });
  window.addEventListener("resize", function () { draw(); });

  // ---------- selection + star card ----------
  function select(o, center) {
    S.sel = o; renderCard(); var c = current(o);
    if (center && c) { if (c.alt > 0) { S.view.alt0 = Math.max(0, Math.min(90, c.alt)); S.view.az0 = c.az; S.view.zoom = Math.max(S.view.zoom, 2.2); } }
    draw(); $("card").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function riseText(rs) {
    if (rs.circumpolar) return "لا يغيب عن موقعك (قطبي الدوران) · العبور " + t(rs.transit) + " على ارتفاع " + f1(rs.transit_alt) + "°";
    if (rs.never_rises) return "لا يشرق أبداً من خط عرضك";
    return "الشروق " + t(rs.rise) + " · العبور " + t(rs.transit) + " (ارتفاع " + f1(rs.transit_alt) + "°) · الغروب " + t(rs.set);
  }
  function renderCard() {
    var o = current(S.sel), el = $("card"); if (!o) { el.hidden = true; return; }
    el.innerHTML = cardHtml(o, true); el.hidden = false;
  }
  // Full information for one object. `guide` adds the camera/finding hint.
  function cardHtml(o, guide) {
    var v = E.visibility(o.mag, o.alt, S.cond), g = AR.active ? E.guide(AR.pose.alt, AR.pose.az, o.alt, o.az) : null, h = "";
    var pos = "<dt>الارتفاع والسمت</dt><dd>" + f1(o.alt) + "° فوق الأفق · سمت " + f1(o.az) + "° (" + E.compassAr(o.az) + ")</dd>";
    if (o.kind === "star") {
      var s = o.s, an = E.arabicName(s, S.names), col = E.colorInfo(s), temp = E.temperatureFromBV(s.ci), comp = E.completeness(s);
      var con = S.cons.filter(function (c) { return c.id === s.con; })[0];
      var rs = E.starRiseSet(s, S.obs, new Date(S.date.getTime() - 12 * 3600000));
      h = "<h2>" + esc(an.text) + "</h2><div class=\"sub\">" + ({ traditional: "اسم عربي موروث", designation: "تسمية منهجية (لا يوجد اسم عربي موروث مسجّل لهذا النجم في قائمتنا)", international: "الاسم العالمي (لا يوجد اسم عربي موروث مسجّل في قائمتنا)", catalogue: "رقم الفهرس" }[an.kind]) + " · <span class=\"badge " + v.id + "\">" + esc(v.ar) + "</span></div><dl>" +
        "<dt>الاسم العالمي</dt><dd>" + esc(s.name_en || "—") + "</dd><dt>الاسم العلمي</dt><dd dir=\"ltr\" style=\"text-align:right\">" + esc(E.scientificName(s) || "—") + (s.hip ? " · HIP " + s.hip : "") + "</dd>" +
        "<dt>الكوكبة</dt><dd>" + esc(con ? con.ar + " (" + con.iau + ")" : s.con || "—") + "</dd>" +
        "<dt>المسافة</dt><dd>" + (s.dist_ly ? f1(s.dist_ly, s.dist_ly < 100 ? 1 : 0) + " سنة ضوئية" : "غير متاحة في الفهرس") + "</dd>" +
        "<dt>القدر الظاهري</dt><dd>" + f1(s.mag, 2) + " · " + esc(E.brightnessAr(s.mag)) + (v.mag_eff !== null ? " (بعد امتصاص الجو عند هذا الارتفاع ≈ " + f1(v.mag_eff, 1) + ")" : "") + "</dd>" +
        "<dt>القدر المطلق</dt><dd>" + f1(s.absmag, 2) + "</dd>" +
        "<dt>التصنيف الطيفي واللون</dt><dd>" + esc(s.spect || "—") + (s.spect && /comp/i.test(s.spect) ? " (طيف مركّب لنجم متعدد)" : "") + (col ? " · " + col.ar + (col.from === "bv" ? " (من مؤشر اللون)" : "") : "") + (s.ci !== null ? " · مؤشر اللون B−V = " + f1(s.ci, 2) : "") + "</dd>" +
        "<dt>درجة الحرارة</dt><dd>" + (temp ? "≈ " + temp.toLocaleString("en") + " كلفن (تقدير محسوب من مؤشر اللون بطريقة Ballesteros 2012، وليس قياساً من الفهرس)" : "غير متاحة") + "</dd>" +
        "<dt>المطلع المستقيم والميل (J2000)</dt><dd dir=\"ltr\" style=\"text-align:right\">" + E.hms(s.ra) + " · " + E.dms(s.dec) + "</dd>" + pos +
        "<dt>الليلة</dt><dd>" + riseText(rs) + "</dd>" +
        "<dt>نجم ثنائي أو متعدد</dt><dd>" + (s.multiple ? "نعم — عضو في نظام من " + s.multiple + " مكوّنات مسجّلة في الفهرس" : "لا توجد مكوّنات مسجّلة في الفهرس") + (s.variable ? " · نجم متغيّر (" + esc(s.variable) + ")" : "") + "</dd>" +
        "<dt>المصدر واكتمال البيانات</dt><dd>HYG v4.1 · " + comp.have + " من " + comp.of + " حقول أساسية متوفرة</dd></dl>";
      var note = S.names && S.names.notes ? S.names.notes[String(o.s.hip)] : null;
      if (note) h += "<p class=\"sub-txt\" style=\"margin-top:8px\"><b>معلومة:</b> " + esc(note) + "</p>";
    } else if (o.kind === "planet") {
      var p = o.p, con2 = S.cons.filter(function (c) { return c.id === p.con; })[0];
      h = "<h2>" + esc(p.name_ar) + " <small class=\"badge\">كوكب</small></h2><div class=\"sub\"><span class=\"badge " + v.id + "\">" + esc(v.ar) + "</span></div><dl>" +
        "<dt>القدر الظاهري</dt><dd>" + f1(p.mag, 1) + "</dd><dt>المسافة عن الأرض</dt><dd>" + f1(p.dist_au, 3) + " وحدة فلكية</dd>" +
        "<dt>في كوكبة</dt><dd>" + esc(con2 ? con2.ar : p.con || "—") + "</dd><dt>المطلع المستقيم والميل (تاريخ الرصد)</dt><dd dir=\"ltr\" style=\"text-align:right\">" + E.hms(p.ra) + " · " + E.dms(p.dec) + "</dd>" + pos +
        "<dt>كيف تميّزه</dt><dd>الكواكب لا تتلألأ عادة مثل النجوم، وتتحرك ببطء بين النجوم من ليلة لأخرى.</dd><dt>المصدر</dt><dd>محسوب بـ Astronomy Engine (دقة نحو دقيقة قوسية)</dd></dl>";
    } else if (o.kind === "moon") {
      h = "<h2>القمر</h2><dl><dt>الطور</dt><dd>" + S.moon.phase_ar + " · إضاءة " + Math.round(S.moon.illumination * 100) + "٪</dd>" + pos + "<dt>المصدر</dt><dd>محسوب بـ Astronomy Engine</dd></dl>";
    } else {
      h = "<h2>الشمس</h2><dl>" + pos + "</dl><p class=\"sub-txt\">لا تنظر إلى الشمس مباشرة ولا عبر الكاميرا أو أي منظار.</p>";
    }
    if (!guide) return h;
    if (g) h += "<p class=\"sub-txt\"><b>إرشاد الكاميرا:</b> " + esc(g.text) + "</p>";
    else if (o.alt <= 0) h += "<p class=\"sub-txt\">الجرم تحت الأفق الآن.</p>";
    else h += "<p class=\"sub-txt\">للعثور عليه: انظر نحو " + E.compassAr(o.az) + " وارفع نظرك " + Math.round(o.alt) + "° فوق الأفق (قبضة اليد الممدودة ≈ 10°).</p>";
    return h;
  }

  // ---------- search ----------
  $("q").addEventListener("input", function () {
    var q = $("q").value.trim(), out = [];
    if (q) {
      var nq = E.normalizeAr(q);
      S.planets.forEach(function (p) { if (E.normalizeAr(p.name_ar).indexOf(nq) >= 0 || p.id.toLowerCase().indexOf(q.toLowerCase()) === 0) out.push({ o: { kind: "planet", p: p }, label: p.name_ar, sub: "كوكب" }); });
      if (E.normalizeAr("القمر").indexOf(nq) >= 0 || "moon".indexOf(q.toLowerCase()) === 0) out.push({ o: { kind: "moon" }, label: "القمر", sub: "" });
      E.search(S.index, q, 8).forEach(function (s) { out.push({ o: { kind: "star", i: s.idx }, label: E.arabicName(s, S.names).text, sub: (s.name_en || E.scientificName(s) || "") + " · قدر " + f1(s.mag, 1) }); });
    }
    $("results").innerHTML = out.length || !q ? "" : "<p class=\"sub-txt\">لا توجد نتيجة في الفهرس (نجوم حتى القدر 6.5 والكواكب والقمر).</p>";
    out.forEach(function (r) {
      var b = document.createElement("button"); b.type = "button";
      var c = current(r.o);
      b.innerHTML = "<span>" + esc(r.label) + "</span><small>" + esc(r.sub) + " · " + (c && c.alt > 0 ? "فوق الأفق" : "تحت الأفق") + "</small>";
      b.onclick = function () { $("results").innerHTML = ""; $("q").value = r.label; select(r.o, true); };
      $("results").appendChild(b);
    });
  });

  // ---------- lists ----------
  Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { b.onclick = function () { S.list = b.getAttribute("data-l"); Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (x) { x.setAttribute("aria-pressed", x === b); }); renderList(); }; });
  function pick(o) { return "<button type=\"button\" data-pick='" + esc(JSON.stringify(o)) + "'>اعرض</button>"; }
  function renderList() {
    var el = $("list"); if (!S.frame) return; var h = "";
    if (S.list === "now") {
      var n = S._top || 10, rows = [];
      for (var i = 0; i < S.stars.length && rows.length < n; i++) { var v = E.visibility(S.stars[i].mag, S.hor[i].alt, S.cond); if (v.id === "visible" || v.id === "marginal") rows.push([i, v]); }
      h = "<div class=\"row\" style=\"margin-bottom:6px\"><button type=\"button\" id=\"top10\" aria-pressed=\"" + (n === 10) + "\">ألمع 10</button><button type=\"button\" id=\"top20\" aria-pressed=\"" + (n === 20) + "\">ألمع 20</button></div>";
      h += rows.length ? "<table><tr><th>النجم</th><th>القدر</th><th>الاتجاه</th><th>الارتفاع</th><th></th></tr>" + rows.map(function (r) { var s = S.stars[r[0]], hh = S.hor[r[0]]; return "<tr><td>" + esc(E.arabicName(s, S.names).text) + "<br><small class=\"badge " + r[1].id + "\">" + esc(r[1].id === "visible" ? "يُرى غالباً" : "على حد الرؤية") + "</small></td><td>" + f1(s.mag, 1) + "</td><td>" + E.compassAr(hh.az) + "</td><td>" + f1(hh.alt, 0) + "°</td><td>" + pick({ kind: "star", i: r[0] }) + "</td></tr>"; }).join("") + "</table>"
        : "<p class=\"sub-txt\">لا توجد نجوم مرجّح ظهورها بالعين الآن (" + esc(S.cond.notes.join("، ") || "حسب حد الرؤية المقدّر") + ").</p>";
      h += "<p class=\"sub-txt\">الترتيب حسب السطوع، ويشمل فقط ما يرجح ظهوره بعد احتساب الارتفاع وامتصاص الجو والشفق والقمر والتلوث الضوئي" + (S.cloud === null ? " (الغيوم غير محتسبة لعدم توفرها)" : "") + ".</p>";
    } else if (S.list === "later") {
      var nw = E.nightWindow(S.obs, S.date), end = nw.sunrise ? new Date(nw.sunrise) : new Date(S.date.getTime() + 10 * 3600000), rowsL = [];
      for (var j = 0; j < S.stars.length && rowsL.length < 15; j++) {
        var s2 = S.stars[j]; if (s2.mag > 2.5 || S.hor[j].alt > 0) continue;
        var rs = E.starRiseSet(s2, S.obs, S.date); if (rs.rise && new Date(rs.rise) < end) rowsL.push([j, rs]);
      }
      h = "<p class=\"sub-txt\">الغروب " + t(nw.sunset) + " · بداية الظلام الفلكي " + t(nw.dusk_astronomical) + " · نهايته " + t(nw.dawn_astronomical) + " · الشروق " + t(nw.sunrise) + "</p>";
      h += rowsL.length ? "<table><tr><th>النجم اللامع</th><th>يشرق</th><th>من جهة</th><th></th></tr>" + rowsL.sort(function (a, b) { return a[1].rise < b[1].rise ? -1 : 1; }).map(function (r) { var s = S.stars[r[0]]; return "<tr><td>" + esc(E.arabicName(s, S.names).text) + " (" + f1(s.mag, 1) + ")</td><td>" + t(r[1].rise) + "</td><td>الشرق" + (s.dec > 20 ? " الشمالي" : s.dec < -20 ? " الجنوبي" : "") + "</td><td>" + pick({ kind: "star", i: r[0] }) + "</td></tr>"; }).join("") + "</table>" : "<p class=\"sub-txt\">لا نجوم لامعة (قدر ≤ 2.5) تشرق قبل الفجر.</p>";
    } else if (S.list === "sys") {
      h = "<table><tr><th>الجرم</th><th>القدر</th><th>الحالة</th><th></th></tr>" + S.planets.map(function (p) { var v = E.visibility(p.mag, p.alt, S.cond); return "<tr><td>" + esc(p.name_ar) + "</td><td>" + f1(p.mag, 1) + "</td><td><small class=\"badge " + v.id + "\">" + esc(v.ar) + "</small>" + (p.alt > 0 ? "<br>" + E.compassAr(p.az) + " · " + f1(p.alt, 0) + "°" : "") + "</td><td>" + pick({ kind: "planet", p: { id: p.id } }) + "</td></tr>"; }).join("") + "</table>";
      h += "<p class=\"sub-txt\"><b>القمر:</b> " + S.moon.phase_ar + "، إضاءة " + Math.round(S.moon.illumination * 100) + "٪. الأطوار القادمة: " + E.nextMoonPhases(S.date, 4).map(function (m) { return m.label + " " + dt(m.date); }).join(" · ") + "</p>";
      h += "<p class=\"sub-txt\">أورانوس على حد الرؤية بالعين في سماء مظلمة جداً، ونبتون لا يُرى إلا بمنظار.</p>";
    } else if (S.list === "meteors") {
      var mp = E.meteorPeaks(S.date);
      h = "<table><tr><th>الزخة</th><th>الذروة المتوقعة</th><th>المعدل عند الذروة (ZHR)</th><th>القمر</th></tr>" + mp.map(function (m) { return "<tr><td>" + esc(m.ar) + "<br><small>" + esc(m.en) + " · نشطة " + esc(m.active) + "</small></td><td>" + dt(m.peak) + "</td><td>" + m.zhr + "</td><td>" + Math.round(m.moon_illumination * 100) + "٪</td></tr>"; }).join("") + "</table>";
      h += "<p class=\"sub-txt\">المصدر: " + esc(E.METEOR_SOURCE) + ". موعد الذروة محسوب من خط طول الشمس عند الذروة (λ☉)، وقد يتقدم أو يتأخر ساعات. ZHR معدل نظري في سماء مثالية والمشع في سمت الرأس؛ العدد الفعلي أقل غالباً، وضوء القمر يقلله.</p>";
    } else if (S.list === "lp") {
      h = "<p class=\"sub-txt\">التلوث الضوئي يرفع سطوع السماء فيختفي النجم الخافت. حدد مستوى سماء موقعك (مقياس بورتل) من القائمة أعلاه؛ لا توجد لدينا خريطة تلوث ضوئي مجانية مفتوحة نقرأ منها قيمة موقعك تلقائياً، لذلك يبقى الاختيار يدوياً.</p><table><tr><th>المستوى</th><th>الوصف</th><th>أخفت نجم يُرى تقريباً</th></tr>" +
        Object.keys(E.BORTLE).map(function (k) { return "<tr" + (Number(k) === S.bortle ? " style=\"background:rgba(61,143,224,.2)\"" : "") + "><td>" + k + "</td><td>" + esc(E.BORTLE[k].ar) + "</td><td>" + E.BORTLE[k].nelm + "</td></tr>"; }).join("") + "</table><p class=\"sub-txt\">المرجع: مقياس بورتل (Bortle 2001). الأرقام متوسطات تقريبية؛ وتكيّف العين مع الظلام 20–30 دقيقة يحسّن الرؤية. الغبار والرطوبة يرفعان امتصاص الجو قرب الأفق.</p>";
    } else if (S.list === "learn") {
      var named = S.stars.filter(function (s) { return s.name_ar; }).slice(0, 40);
      h = "<p class=\"sub-txt\"><b>الكوكبة</b> منطقة من السماء حددها الاتحاد الفلكي الدولي (88 كوكبة)، والخطوط بين نجومها رسوم توضيحية لتسهيل التعرف وليست روابط حقيقية؛ فنجوم الكوكبة الواحدة قد تفصل بينها مئات السنين الضوئية.</p><p class=\"sub-txt\"><b>الأسماء العربية الموروثة:</b> كثير من أسماء النجوم العالمية أصلها عربي، مثل الدبران (Aldebaran) والنسر الواقع (Vega عبر «واقع») ورجل الجبار (Rigel) ومنكب الجوزاء (Betelgeuse). القائمة أدناه أشهرها في فهرسنا:</p>" +
        "<table><tr><th>الاسم العربي</th><th>الاسم العالمي</th><th>الكوكبة</th><th></th></tr>" + named.map(function (s) { var c = S.cons.filter(function (x) { return x.id === s.con; })[0]; return "<tr><td>" + esc(s.name_ar) + "</td><td>" + esc(s.name_en || "") + "</td><td>" + esc(c ? c.ar : s.con) + "</td><td>" + pick({ kind: "star", i: s.idx }) + "</td></tr>"; }).join("") + "</table>" +
        "<p class=\"sub-txt\">مرجع الأسماء: Kunitzsch & Smart, A Dictionary of Modern Star Names (2006)، مع اختيار ما ثبت أصله العربي فقط.</p>";
    }
    el.innerHTML = h;
    Array.prototype.forEach.call(el.querySelectorAll("[data-pick]"), function (b) { b.onclick = function () { var o = JSON.parse(b.getAttribute("data-pick")); if (o.kind === "planet") o.p = S.planets.filter(function (p) { return p.id === o.p.id; })[0]; select(o, true); }; });
    var t10 = $("top10"), t20 = $("top20"); if (t10) { t10.onclick = function () { S._top = 10; renderList(); }; t20.onclick = function () { S._top = 20; renderList(); }; }
  }

  // ---------- AR mode ----------
  var AR = { active: false, pose: { alt: 0, az: 0, roll: 0 }, raw: null, ios: null, calib: { d_az: 0, d_alt: 0, d_roll: 0 }, abs: false, stream: null, hasCompass: false, smoothAz: null, calTarget: null, lastMatch: null };
  try { var c0 = DevicePose.restoreCalibration(JSON.parse(localStorage.getItem("marsed.sky.calib") || "null")); if (c0) AR.calib = c0; else localStorage.removeItem("marsed.sky.calib"); var fv = Number(localStorage.getItem("marsed.sky.fov")); if (fv >= 40 && fv <= 90) $("fov").value = fv; } catch (e) {}
  $("fovVal").textContent = $("fov").value + "°";
  $("fov").addEventListener("input", function () { $("fovVal").textContent = $("fov").value + "°"; try { localStorage.setItem("marsed.sky.fov", $("fov").value); } catch (e) {} });
  function setMode(ar) {
    $("modeMap").setAttribute("aria-pressed", !ar); $("modeAr").setAttribute("aria-pressed", ar); $("mapPane").hidden = ar; $("arPane").hidden = !ar;
    if (!ar) { stopAr(); draw(); }
  }
  $("modeMap").onclick = function () { setMode(false); }; $("modeAr").onclick = function () { setMode(true); };
  function onOrient(e) {
    if (e.alpha === null || e.beta === null) return;
    var screenAngle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    var offset = 0;
    if (typeof e.webkitCompassHeading === "number" && isFinite(e.webkitCompassHeading)) {
      var io = DevicePose.iosOffset(e.alpha, e.beta, e.gamma, e.webkitCompassHeading); if (io !== null) AR.ios = AR.ios === null ? io : DevicePose.smoothAngle(AR.ios + 180, io + 180, 0.1) - 180;
      AR.hasCompass = true; offset = (AR.ios || 0) + S.decl;
    } else if (e.absolute || e.type === "deviceorientationabsolute") { AR.hasCompass = true; offset = S.decl; }
    var p = DevicePose.pose(e.alpha, e.beta, e.gamma, screenAngle, offset + AR.calib.d_az); if (!p) return;
    (AR.azHist = AR.azHist || []).push(p.az); if (AR.azHist.length > 30) AR.azHist.shift();
    AR.smoothAz = DevicePose.smoothAngle(AR.smoothAz, p.az, 0.25);
    AR.pose = { alt: p.alt + AR.calib.d_alt, az: AR.smoothAz, roll: p.roll + (AR.calib.d_roll || 0) };
  }
  function startAr() {
    var askMotion = typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function" ? DeviceOrientationEvent.requestPermission().catch(function () { return "denied"; }) : Promise.resolve("granted");
    $("arInfo").textContent = "جارٍ طلب أذونات الحركة والكاميرا…";
    AR.motion = null;
    // Motion and camera are independent: either can be refused without blocking the other.
    askMotion.then(function (st) {
      AR.motion = st === "granted";
      if (AR.motion) { if ("ondeviceorientationabsolute" in window) { window.addEventListener("deviceorientationabsolute", onOrient); AR.abs = true; } else window.addEventListener("deviceorientation", onOrient); }
      begin(); startCamera();
    });
    function begin() {
      AR.active = true; $("arStart").hidden = true; $("arCal").disabled = !AR.motion; loop();
      try { $("arWrap").scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {} // scroll-margin keeps it below the iPhone status bar // keep the guide panel on screen
    }
  }
  // Camera start/retry (user taps only). The overlay keeps working on black if the camera is unavailable.
  function startCamera() {
    var v = $("cam");
    AR.camErr = "جارٍ تشغيل الكاميرا…"; AR.camState = "starting"; $("arRetry").hidden = true; camState("جارٍ تشغيل الكاميرا… إن ظهر طلب إذن فاضغط «سماح».", false);
    if (AR.unwatch) AR.unwatch(); CameraStream.stop(AR.stream); AR.stream = null; $("arMatch").disabled = true;
    CameraStream.start(v, {
      constraints: { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      fallback: { video: true, audio: false }, timeoutMs: 8000
    }).then(function (r) {
      if (!AR.active) { CameraStream.stop(r.stream); return; }
      AR.stream = r.stream; AR.camErr = null; AR.camState = "on"; camState("الكاميرا تعمل.", false); $("arMatch").disabled = false;
      AR.unwatch = CameraStream.watch(r.stream, function (c) { AR.stream = null; AR.camErr = c.ar; AR.camState = "ended"; camState(c.ar, true); $("arMatch").disabled = true; $("arRetry").hidden = !AR.active; AR.gStamp = null; });
    }).catch(function (c) {
      AR.camErr = c.ar + " تُعرض الأسماء على خلفية سوداء."; AR.camState = "failed"; camState(AR.camErr, true); $("arRetry").hidden = !c.retry; AR.gStamp = null;
    });
  }
  // Camera state is also written under the camera box, so it stays readable whatever part of the box is on screen.
  function camState(text, bad) { var el = $("arCamState"); el.textContent = text ? "الكاميرا: " + text : ""; el.classList.toggle("error", !!bad); }
  function stopAr() {
    AR.active = false; AR.seen = null; camState("", false); window.removeEventListener("deviceorientationabsolute", onOrient); window.removeEventListener("deviceorientation", onOrient);
    if (AR.unwatch) AR.unwatch(); CameraStream.stop(AR.stream); AR.stream = null; $("arRetry").hidden = true;
    $("arStart").hidden = false; $("arGuide").hidden = true; $("arWrap").classList.remove("gon");
  }
  $("arStart").onclick = startAr;
  $("arRetry").onclick = startCamera;
  var arc = $("ar"), ax = arc.getContext("2d");
  var arProject = ArView.project;
  // One failing frame must not stop the overlay for good: report it and keep drawing.
  function loop() {
    if (!AR.active) return;
    try { drawFrame(); } catch (e) { try { $("arInfo").textContent = "خطأ في رسم الطبقة: " + (e && e.message ? e.message : e); } catch (e2) {} }
    requestAnimationFrame(loop);
  }
  function drawFrame() {
    var d = window.devicePixelRatio || 1, r = arc.getBoundingClientRect(); arc.width = r.width * d; arc.height = r.height * d;
    var W = arc.width, H = arc.height, fov = Number($("fov").value), pose = AR.pose;
    ax.clearRect(0, 0, W, H);
    if (Date.now() - (AR.lastFrame || 0) > 15000) { if (S.live) S.date = new Date(); compute(); AR.lastFrame = Date.now(); }
    var M = AR.lastMatch && AR.lastMatch.ok ? AR.lastMatch : null;
    // Focus mode (guide aiming at a target): hide lines and names so the target stands out.
    var F = !!AR.focus;
    if (AR.seen && !SeenStars.isFresh(AR.seen, Date.now())) { AR.seen = null; AR.msg = { t: Date.now(), text: "مرّ أكثر من 10 دقائق على الصورة؛ عادت الخريطة لعرض كل النجوم. اضغط «تعرّف» من جديد." }; }
    var labels = [], SEEN = AR.seen, seenSet = SEEN ? SEEN.starIds.reduce(function (o, k) { o[k] = 1; return o; }, {}) : null, seenOn = 0;
    $("arSeen").textContent = SEEN ? "عرض كل النجوم" : "تعرّف على ما تراه";
    // Constellation lines.
    ax.strokeStyle = "rgba(124,196,255,.55)"; ax.lineWidth = 1.2 * d;
    if (!F) S.cons.forEach(function (c) { if (SEEN || !AR.showLines) return; c.lines.forEach(function (seg) { ax.beginPath(); var f = true; seg.forEach(function (pt) { var h = E.horizontalFromVector(S.frame, E.raDecVector(pt[0], pt[1])), q = arProject(h.alt, h.az, W, H, pose, fov); if (!q) { f = true; return; } if (f) { ax.moveTo(q.x, q.y); f = false; } else ax.lineTo(q.x, q.y); }); ax.stroke(); }); });
    // Stars.
    for (var i = 0; i < S.stars.length; i++) {
      var s = S.stars[i]; if (s.mag > (F ? 2.5 : 4.5)) break; if (SEEN && !seenSet[i]) continue; if (!SEEN && !AR.showStars) break; var h = S.hor[i]; if (h.alt < -2) continue;
      var q = arProject(h.alt, h.az, W, H, pose, fov); if (!q || q.x < 0 || q.y < 0 || q.x > W || q.y > H) continue;
      if (SEEN) {
        seenOn++; ax.strokeStyle = "#7fd1ae"; ax.lineWidth = 2 * d; ax.beginPath(); ax.arc(q.x, q.y, 11 * d, 0, 7); ax.stroke();
        // Stars come brightest first; a name that would overlap an earlier one is skipped (the circle stays).
        ax.font = "bold " + (14 * d) + "px sans-serif"; ax.textAlign = "center"; var nm = E.arabicName(s, S.names).text, tw = ax.measureText(nm).width, box = { l: q.x - tw / 2 - 2 * d, r: q.x + tw / 2 + 2 * d, t: q.y - 32 * d, b: q.y - 12 * d };
        if (!labels.some(function (o) { return box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t; })) { labels.push(box); ax.lineWidth = 4 * d; ax.strokeStyle = "rgba(0,0,0,.8)"; ax.strokeText(nm, q.x, q.y - 16 * d); ax.fillStyle = "#fff"; ax.fillText(nm, q.x, q.y - 16 * d); }
        continue;
      }
      ax.strokeStyle = F ? "rgba(255,255,255,.35)" : "rgba(255,255,255,.85)"; ax.lineWidth = 1.2 * d; ax.beginPath(); ax.arc(q.x, q.y, Math.max(3, 9 - s.mag * 1.4) * d * (F ? 0.6 : 1), 0, 7); ax.stroke();
      if (!F && (s.name_ar || s.mag < 2)) { ax.fillStyle = "#fff"; ax.font = (13 * d) + "px sans-serif"; ax.textAlign = "center"; ax.fillText(E.arabicName(s, S.names).text, q.x, q.y - 12 * d); }
    }
    S.planets.forEach(function (p) { if (SEEN && SEEN.planetIds.indexOf(p.id) < 0) return; if (!SEEN && !AR.showStars) return; var q = arProject(p.alt, p.az, W, H, pose, fov); if (!q) return; if (SEEN) seenOn++; ax.fillStyle = F ? "rgba(255,207,90,.45)" : "#ffcf5a"; ax.font = "bold " + (14 * d) + "px sans-serif"; ax.textAlign = "center"; ax.fillText(F ? "◆" : "◆ " + p.name_ar, q.x, q.y + 5 * d); });
    var mq = arProject(S.moon.alt, S.moon.az, W, H, pose, fov); if (mq && !F && !SEEN && AR.showStars) { ax.fillStyle = "#f3ead2"; ax.font = (14 * d) + "px sans-serif"; ax.textAlign = "center"; ax.fillText("القمر", mq.x, mq.y + 28 * d); }
    // Horizon line.
    ax.strokeStyle = "rgba(127,209,174,.8)"; ax.lineWidth = 2 * d; ax.beginPath(); var fh = true;
    for (var a = 0; a <= 360; a += 2) { var hq = arProject(0, a, W, H, pose, fov); if (!hq) { fh = true; continue; } if (fh) { ax.moveTo(hq.x, hq.y); fh = false; } else ax.lineTo(hq.x, hq.y); }
    ax.stroke();
    [[0, "ش"], [90, "ق"], [180, "ج"], [270, "غ"]].forEach(function (c) { var q = arProject(1, c[0], W, H, pose, fov); if (q) { ax.fillStyle = "#7fd1ae"; ax.font = "bold " + (16 * d) + "px sans-serif"; ax.fillText(c[1], q.x, q.y); } });
    // Target guide.
    var o = current(S.sel), info = AR.motion === false ? "<b>لم يُسمح بالوصول إلى حساسات الحركة؛ لا يمكن معرفة اتجاه الهاتف.</b> فعّلها من إعدادات المتصفح أو استخدم خريطة السماء." : "اتجاه الكاميرا: " + E.compassAr(pose.az) + " (" + f1(pose.az, 0) + "°) · ارتفاع " + f1(pose.alt, 0) + "°";
    if (AR.camErr) info += "<br>" + esc(AR.camErr);
    if (AR.motion && !AR.hasCompass) info += " · <b>لا تتوفر بوصلة مطلقة؛ الاتجاه نسبي حتى تعاير على نجم</b>";
    if (AR.calib.d_az || AR.calib.d_alt) info += " · معايرة مطبّقة (" + f1(AR.calib.d_az, 1) + "°)";
    if (o) {
      var g = E.guide(pose.alt, pose.az, o.alt, o.az), tq = arProject(o.alt, o.az, W, H, pose, fov);
      info += "<br><b>" + esc(objName(o)) + ":</b> " + esc(o.alt <= 0 ? "تحت الأفق الآن" : g.text);
      if (tq && tq.x > 0 && tq.y > 0 && tq.x < W && tq.y < H) {
        var pulse = F ? 1 + 0.15 * Math.sin(Date.now() / 180) : 1;
        ax.strokeStyle = "#ff4d6d"; ax.lineWidth = 3 * d; ax.beginPath(); ax.arc(tq.x, tq.y, 22 * d * pulse, 0, 7); ax.stroke();
        if (F) { ax.font = "bold " + (16 * d) + "px sans-serif"; ax.textAlign = "center"; ax.lineWidth = 4 * d; ax.strokeStyle = "rgba(0,0,0,.75)"; ax.strokeText(objName(o), tq.x, tq.y - 30 * d); ax.fillStyle = "#ff8fa3"; ax.fillText(objName(o), tq.x, tq.y - 30 * d);
          ax.setLineDash([6 * d, 6 * d]); ax.strokeStyle = "rgba(255,77,109,.7)"; ax.lineWidth = 2 * d; ax.beginPath(); ax.moveTo(W / 2, H / 2); ax.lineTo(tq.x, tq.y); ax.stroke(); ax.setLineDash([]); }
      }
      else if (o.alt > 0 && !AR.guideOn) { var ang = Math.atan2(-g.d_alt, g.d_az); ax.save(); ax.translate(W / 2, H / 2); ax.rotate(ang); ax.fillStyle = "#ff4d6d"; ax.beginPath(); ax.moveTo(90 * d, 0); ax.lineTo(60 * d, -16 * d); ax.lineTo(60 * d, 16 * d); ax.fill(); ax.restore(); }
    }
    identifyCentre(W, H, d, fov, pose);
    guideStep(W, H, d, fov, pose);
    if (AR.msg && Date.now() - AR.msg.t < 8000) info += "<br><b>" + esc(AR.msg.text) + "</b>";
    if (SEEN) info += "<br><b>" + esc(SeenStars.summary(SEEN, Date.now(), seenOn)) + "</b>";
    else if (M) info += "<br>آخر مطابقة صورة: " + M.inliers + " نجوم متطابقة · خطأ ≈ " + f1(M.err_deg, 2) + "°";
    $("arInfo").innerHTML = info;
  }

  // ---------- «وجّه لتعرف»: what is at the centre of the view ----------
  function arCandidates() {
    var c = [];
    for (var i = 0; i < S.stars.length; i++) { var s = S.stars[i]; if (s.mag > 4.5) break; var h = S.hor[i]; if (h.alt < -1) continue; c.push({ kind: "star", i: i, alt: h.alt, az: h.az, mag: s.mag, label: E.arabicName(s, S.names).text }); }
    S.planets.forEach(function (p) { c.push({ kind: "planet", p: p, alt: p.alt, az: p.az, mag: p.mag, label: p.name_ar }); });
    c.push({ kind: "moon", alt: S.moon.alt, az: S.moon.az, mag: S.moon.mag, label: "القمر" });
    (AR.satPos || []).forEach(function (x) { c.push(x); });
    return c;
  }
  function updateSats() {
    if (!AR.sats || Date.now() - (AR.satT || 0) < 1000) return;
    AR.satT = Date.now(); var now = S.live ? new Date() : S.date, obs = { lat: S.place.lat, lon: S.place.lon, height_m: 0 }, out = [];
    AR.sats.forEach(function (sat) { var q = SatRadar.positionAt(sat, now, obs); if (q && q.elevation_deg > 0) out.push({ kind: "satellite", alt: q.elevation_deg, az: q.azimuth_deg, mag: 3, label: sat.name, id: sat.id, lit: safeLit(sat, now, obs), range_km: q.range_km }); });
    AR.satPos = out;
  }
  function safeLit(sat, now, obs) { try { var v = SatRadar.visibilityAt(sat, now, obs, 0); return v ? v.sunlit : null; } catch (e) { return null; } }
  function identifyCentre(W, H, d, fov, pose) {
    updateSats();
    (AR.satPos || []).forEach(function (x) { var q = arProject(x.alt, x.az, W, H, pose, fov); if (!q) return; ax.fillStyle = "#6ef0b0"; ax.font = (12 * d) + "px sans-serif"; ax.textAlign = "center"; ax.fillText("✦ " + x.label, q.x, q.y + 4 * d); });
    var el = $("arId");
    if (!AR.idOn || AR.focus) { el.hidden = true; AR.idShown = null; return; }
    var r = PointIdentify.identify(arCandidates(), { alt: pose.alt, az: pose.az }, fov);
    var M = AR.lastMatch && AR.lastMatch.ok ? { ageSec: (Date.now() - AR.lastMatch.t) / 1000, errDeg: AR.lastMatch.err_deg, inliers: AR.lastMatch.inliers } : null;
    var conf = PointIdentify.confidence(r, M);
    // Reticle: its radius matches the capture radius; colour follows the confidence.
    var rp = Math.max(14 * d, r.radius / fov * W), col = !r.best ? "rgba(255,255,255,.55)" : conf.level === "high" ? "#5fe39a" : conf.level === "ambiguous" ? "#ff8a8a" : "#ffe9a8";
    ax.strokeStyle = col; ax.lineWidth = 2 * d; ax.beginPath(); ax.arc(W / 2, H / 2, rp, 0, 7); ax.stroke();
    ax.beginPath(); ax.moveTo(W / 2 - 6 * d, H / 2); ax.lineTo(W / 2 + 6 * d, H / 2); ax.moveTo(W / 2, H / 2 - 6 * d); ax.lineTo(W / 2, H / 2 + 6 * d); ax.stroke();
    var key = r.best ? r.best.kind + ":" + (r.best.i !== undefined ? r.best.i : r.best.p ? r.best.p.id : r.best.id || "") : "";
    // Show only after the same object stays in the circle for 0.6 s (no flicker while sweeping).
    if (key !== AR.idCand) { AR.idCand = key; AR.idSince = Date.now(); }
    if (Date.now() - AR.idSince < 600) return;
    var stamp = key + "|" + (conf ? conf.level : "");
    if (stamp === AR.idShown) return;
    AR.idShown = stamp; AR.idBest = r.best;
    // Keep the panel between the buttons and the circle so neither the buttons nor the target are covered.
    var bar = document.querySelector(".arbar"), wrapH = $("arWrap").clientHeight, barH = bar ? bar.offsetHeight : 48, ringPx = rp / d;
    el.style.bottom = (barH + 14) + "px"; el.style.maxHeight = Math.max(72, wrapH / 2 - ringPx - barH - 24) + "px";
    if (!r.best) { el.hidden = false; el.innerHTML = "<p class=\"sub-txt\" style=\"margin:0\">ضع الدائرة على نجم أو كوكب لعرض معلوماته.</p>"; return; }
    if (AR.idClosed === key) { el.hidden = true; return; }
    var b = r.best, body;
    if (b.kind === "satellite") {
      body = "<h2>" + esc(b.label) + " <small class=\"badge\">قمر صناعي</small></h2><dl><dt>رقم NORAD</dt><dd>" + b.id + "</dd><dt>المسافة الآن</dt><dd>" + (b.range_km ? Math.round(b.range_km).toLocaleString("en") + " كم" : "—") + "</dd><dt>الإضاءة</dt><dd>" + (b.lit === false ? "في ظل الأرض الآن (لا يُرى)" : b.lit ? "مضاء بالشمس" : "غير معروف") + "</dd><dt>الارتفاع والسمت</dt><dd>" + f1(b.alt) + "° · " + E.compassAr(b.az) + "</dd><dt>المصدر</dt><dd>موقع محسوب بـ SGP4 من عناصر CelesTrak المدارية، وليس رصداً</dd></dl>";
    } else {
      body = cardHtml(current(b.kind === "star" ? { kind: "star", i: b.i } : b.kind === "planet" ? { kind: "planet", p: b.p } : { kind: "moon" }), false);
    }
    var alt = r.others.filter(function (x) { return x.kind !== "satellite"; }).map(function (x) { return esc(x.label); });
    el.innerHTML = "<div class=\"idhead\"><span class=\"conf " + ({ high: "hi", approx: "lo", ambiguous: "amb" }[conf.level]) + "\">الثقة في التعرّف: " + esc(conf.ar) + "</span>" +
      (conf.level !== "high" && !$("arMatch").disabled ? "<button type=\"button\" id=\"idConfirm\">تأكيد بالصورة</button>" : "") + "<button type=\"button\" id=\"idClose\" aria-label=\"إغلاق\">✕</button></div>" +
      "<p class=\"idname\">" + (conf.level === "high" ? "تم التعرّف بالصورة: " : "على الأرجح: ") + "<b>" + esc(b.label || "") + "</b>" + (conf.level === "high" ? "" : " <small>(غير مؤكد)</small>") + "</p>" +
      "<p class=\"sub-txt\" style=\"margin:0 0 4px\">" + esc(conf.note) + (alt.length && conf.level !== "high" ? " أو ربما: " + alt.join("، ") + "." : "") + "</p>" + body;
    el.hidden = false; el.scrollTop = 0;
    var c1 = $("idConfirm"); if (c1) c1.onclick = function () { $("arMatch").click(); AR.idShown = null; };
    $("idClose").onclick = function () { AR.idClosed = key; el.hidden = true; };
  }
  (function () {
    var on = false; try { on = localStorage.getItem("marsed.sky.idcircle") === "1"; } catch (e) {}
    function set(v) { AR.idOn = v; AR.idShown = null; AR.idClosed = null; $("arIdToggle").setAttribute("aria-pressed", v); $("arIdToggle").textContent = v ? "إيقاف دائرة التعريف" : "دائرة التعريف"; $("arWrap").classList.toggle("idon", v); if (!v) $("arId").hidden = true; try { localStorage.setItem("marsed.sky.idcircle", v ? "1" : "0"); } catch (e) {} }
    $("arIdToggle").onclick = function () { set(!AR.idOn); };
    set(on);
  })();
  // Optional overlay layers (camera mode): constellation lines, and stars/planets/Moon with their names.
  // Off = the bare camera picture (the circle, the guide and «تعرّف» results still work). Remembered on this device.
  (function () {
    var st = { lines: true, stars: true }; try { var j = JSON.parse(localStorage.getItem("marsed.sky.arLayers") || "null"); if (j) { st.lines = j.lines !== false; st.stars = j.stars !== false; } } catch (e) {}
    function set(k, v) {
      st[k] = v; AR.showLines = st.lines; AR.showStars = st.stars;
      var b = $(k === "lines" ? "arLines" : "arStars"); b.setAttribute("aria-pressed", v); b.textContent = (k === "lines" ? "الخطوط" : "النجوم") + (v ? ": تعمل" : ": متوقفة");
      try { localStorage.setItem("marsed.sky.arLayers", JSON.stringify(st)); } catch (e) {}
    }
    $("arLines").onclick = function () { set("lines", !st.lines); };
    $("arStars").onclick = function () { set("stars", !st.stars); };
    set("lines", st.lines); set("stars", st.stars);
  })();
  // ---------- الدليل الإرشادي: one instruction at a time + mini compass ----------
  function spread(list) { if (!list || list.length < 5) return null; var sx = 0, cy = 0; list.forEach(function (a) { sx += Math.sin(a * Math.PI / 180); cy += Math.cos(a * Math.PI / 180); }); var R = Math.hypot(sx, cy) / list.length; return R >= 1 ? 0 : Math.sqrt(-2 * Math.log(R)) * 180 / Math.PI; }
  function guideTargets() {
    var c = [];
    S.planets.forEach(function (p) { c.push({ o: { kind: "planet", p: { id: p.id } }, alt: p.alt, az: p.az, mag: p.mag, name: p.name_ar }); });
    if (S.moon) c.push({ o: { kind: "moon" }, alt: S.moon.alt, az: S.moon.az, mag: -10, name: "القمر" });
    for (var i = 0; i < S.stars.length && S.stars[i].mag <= 2; i++) c.push({ o: { kind: "star", i: i }, alt: S.hor[i].alt, az: S.hor[i].az, mag: S.stars[i].mag, name: E.arabicName(S.stars[i], S.names).text });
    return ArGuide.suggestions(c, 6);
  }
  function miniCompass(heading, targetAz) { return ArGuide.compassSvg(heading, targetAz); }
  function guideStep(W, H, d, fov, pose) {
    var el = $("arGuide"); if (!AR.guideOn) { el.hidden = true; AR.focus = false; return; }
    var o = S.sel ? current(S.sel) : null, target = o && o.kind !== "sun" ? { alt: o.alt, az: o.az, name: objName(o) } : null;
    var lockDeg = PointIdentify.radiusFor(fov) * 0.8, ringPx = Math.max(16 * d, lockDeg / fov * W);
    var near = target ? ArGuide.sep(pose.alt, pose.az, target.alt, target.az) <= lockDeg : false;
    if (near && !AR.lockSince) { AR.lockSince = Date.now(); if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) {} }
    if (!near) AR.lockSince = null;
    var matched = !!(AR.lastMatch && AR.lastMatch.ok && Date.now() - AR.lastMatch.t < 120000);
    var g = ArGuide.next({ motion: AR.motion, hasCompass: AR.hasCompass, spreadDeg: spread(AR.azHist), calibrated: !!(AR.calib.d_az || AR.lastMatch), target: target, pose: pose, holdMs: AR.lockSince ? Date.now() - AR.lockSince : 0, matched: matched, cameraOk: !$("arMatch").disabled, lockDeg: lockDeg });
    AR.focus = !!target && g.step >= 4 && g.action !== "done";
    // Centre circle: bring the target into it.
    var cx = W / 2, cy = H / 2, L = 46 * d;
    if (AR.focus || g.action === "done") { ax.strokeStyle = g.action === "hold" || g.action === "confirm" || g.action === "done" ? "#5fe39a" : "rgba(255,255,255,.9)"; ax.lineWidth = 3 * d; ax.beginPath(); ax.arc(cx, cy, ringPx, 0, 7); ax.stroke(); }
    // Big arrow pointing where the target is ON THE SCREEN (accounts for how the phone is tilted).
    var tqs = target ? arProject(target.alt, target.az, W, H, pose, fov) : null, nearOnScreen = tqs && tqs.x > 0 && tqs.y > 0 && tqs.x < W && tqs.y < H && Math.hypot(tqs.x - cx, tqs.y - cy) < ringPx + 120 * d;
    if (!nearOnScreen && g.angle !== null && g.angle !== undefined && ["right", "left", "up", "down"].indexOf(g.action) >= 0) {
      var ox = cx + Math.cos(g.angle) * (ringPx + 60 * d), oy = cy + Math.sin(g.angle) * (ringPx + 60 * d);
      ax.save(); ax.translate(ox, oy); ax.rotate(g.angle); ax.fillStyle = "rgba(255,233,168,.92)"; ax.strokeStyle = "rgba(0,0,0,.5)"; ax.lineWidth = 2 * d;
      ax.beginPath(); ax.moveTo(L, 0); ax.lineTo(0, -L * 0.6); ax.lineTo(0, -L * 0.25); ax.lineTo(-L * 0.8, -L * 0.25); ax.lineTo(-L * 0.8, L * 0.25); ax.lineTo(0, L * 0.25); ax.lineTo(0, L * 0.6); ax.closePath(); ax.fill(); ax.stroke(); ax.restore();
    }
    // Panel: rebuild only when the text changes (keeps buttons clickable).
    var msg = AR.msg && Date.now() - AR.msg.t < 8000 ? AR.msg.text : AR.camErr || "";
    var stamp = g.step + "|" + g.ar + "|" + Math.round(pose.az / 3) + "|" + (target ? Math.round(target.az) : "") + "|" + msg;
    if (stamp === AR.gStamp) return; AR.gStamp = stamp;
    var dots = ""; for (var k = 0; k < g.of; k++) dots += "<i class=\"" + (g.done[k] ? "on" : k === g.step - 1 ? "cur" : "") + "\"></i>";
    var extra = "";
    if (g.action === "choose") extra = "<div class=\"chips\">" + guideTargets().map(function (c, i) { return "<button type=\"button\" data-gi=\"" + i + "\">" + esc(c.name) + "</button>"; }).join("") + "</div>";
    if (g.action === "confirm" && !$("arMatch").disabled) extra = "<div class=\"chips\"><button type=\"button\" id=\"gConfirm\" class=\"pri\">تأكيد بالصورة</button></div>";
    if (g.action === "done") extra = "<div class=\"chips\"><button type=\"button\" id=\"gInfo\" class=\"pri\">اعرض كل المعلومات</button><button type=\"button\" id=\"gOther\">هدف آخر</button></div>";
    if (g.action === "calibrate") extra = "<div class=\"chips\"><button type=\"button\" id=\"gCal\">معايرة على نجم</button></div>";
    if (target && target.alt > 0 && target.alt < 12 && g.step >= 4) msg = (msg ? msg + " · " : "") + target.name + " منخفض قرب الأفق (" + Math.round(target.alt) + "°) جهة " + E.compassAr(target.az) + "، وقد تحجبه المباني أو الأشجار";
    var calOn = Math.abs(AR.calib.d_alt || 0) >= 0.5 || Math.abs(AR.calib.d_az || 0) >= 0.5 || Math.abs(AR.calib.d_roll || 0) >= 0.5;
    if (g.step >= 4 && g.action !== "done") extra += "<div class=\"chips\"><button type=\"button\" id=\"gOther\">تغيير الهدف</button>" + (calOn ? "<button type=\"button\" id=\"gCalReset\">إلغاء المعايرة</button>" : "") + "</div>";
    if (calOn) msg = (msg ? msg + " · " : "") + "معايرة مطبّقة: ارتفاع " + (AR.calib.d_alt >= 0 ? "+" : "") + f1(AR.calib.d_alt, 1) + "° · اتجاه " + (AR.calib.d_az >= 0 ? "+" : "") + f1(AR.calib.d_az, 1) + "°";
    el.innerHTML = miniCompass(pose.az, target ? target.az : null) + "<div class=\"gtxt\"><div class=\"dots\">" + dots + "</div><div class=\"gstep\">الخطوة " + g.step + " من " + g.of + " · " + esc(g.title) + "</div><div class=\"gmain\">" + esc(g.ar) + "</div>" + (msg ? "<div class=\"gsub\">" + esc(msg) + "</div>" : "") + extra + "</div>";
    el.hidden = false; $("arWrap").classList.add("gon");
    var tg = guideTargets();
    Array.prototype.forEach.call(el.querySelectorAll("[data-gi]"), function (b) { b.onclick = function () { var c = tg[Number(b.getAttribute("data-gi"))]; S.sel = c.o.kind === "planet" ? { kind: "planet", p: S.planets.filter(function (p) { return p.id === c.o.p.id; })[0] } : c.o; renderCard(); AR.lockSince = null; AR.gStamp = null; }; });
    var b1 = $("gConfirm"); if (b1) b1.onclick = function () { $("arMatch").click(); AR.gStamp = null; };
    var b2 = $("gInfo"); if (b2) b2.onclick = function () { if (!AR.idOn) $("arIdToggle").click(); AR.idClosed = null; AR.idShown = null; };
    var b3 = $("gOther"); if (b3) b3.onclick = function () { S.sel = null; renderCard(); AR.gStamp = null; AR.lockSince = null; AR.focus = false; };
    var b4 = $("gCal"); if (b4) b4.onclick = function () { $("arCal").click(); };
    var b5 = $("gCalReset"); if (b5) b5.onclick = function () { resetCalibration(); };
  }
  (function () {
    var on = true; try { on = localStorage.getItem("marsed.sky.guide") !== "0"; } catch (e) {}
    function set(v) { AR.guideOn = v; AR.gStamp = null; $("arGuideToggle").setAttribute("aria-pressed", v); $("arGuideToggle").textContent = v ? "إخفاء الدليل" : "الدليل الإرشادي"; if (!v) { $("arGuide").hidden = true; $("arWrap").classList.remove("gon"); } try { localStorage.setItem("marsed.sky.guide", v ? "1" : "0"); } catch (e) {} }
    $("arGuideToggle").onclick = function () { set(!AR.guideOn); };
    set(on);
  })();

  $("arSats").onclick = function () {
    var btn = $("arSats");
    if (AR.sats) { AR.sats = null; AR.satPos = []; btn.setAttribute("aria-pressed", "false"); btn.textContent = "إظهار الأقمار الصناعية"; return; }
    btn.disabled = true; btn.textContent = "جارٍ التحميل…";
    Promise.all([SatRadar.loadGroup("stations"), SatRadar.loadGroup("visual")]).then(function (g) {
      var seen = {}; AR.sats = g[0].satellites.concat(g[1].satellites).filter(function (s) { if (seen[s.id]) return false; seen[s.id] = 1; return true; });
      AR.satT = 0; btn.setAttribute("aria-pressed", "true"); btn.textContent = "إخفاء الأقمار (" + AR.sats.length + ")";
    }).catch(function (e) { AR.msg = { t: Date.now(), text: "تعذّر تحميل العناصر المدارية: " + (e && e.message ? e.message : e) }; btn.textContent = "إظهار الأقمار الصناعية"; })
      .then(function () { btn.disabled = false; });
  };

  // Calibration on a known object.
  $("arCal").onclick = function () {
    var items = [];
    for (var i = 0; i < S.stars.length && items.length < 10; i++) if (S.hor[i].alt > 10 && S.stars[i].mag < 2.2) items.push({ o: { kind: "star", i: i }, label: E.arabicName(S.stars[i], S.names).text });
    S.planets.forEach(function (p) { if (p.alt > 10 && p.mag < 1.5) items.unshift({ o: { kind: "planet", p: p }, label: p.name_ar + " (كوكب)" }); });
    if (S.moon.alt > 5) items.unshift({ o: { kind: "moon" }, label: "القمر" });
    $("calList").innerHTML = items.length ? "" : "<p class=\"sub-txt\">لا توجد أجرام لامعة فوق 10° الآن.</p>";
    items.forEach(function (it) { var b = document.createElement("button"); b.type = "button"; b.textContent = it.label; b.onclick = function () { AR.calTarget = it.o; Array.prototype.forEach.call($("calList").children, function (x) { x.setAttribute("aria-pressed", x === b); }); $("calDone").disabled = false; }; $("calList").appendChild(b); });
    $("calModal").hidden = false;
  };
  $("calDone").onclick = function () {
    var o = current(AR.calTarget); if (!o) return;
    var measured = { alt: AR.pose.alt - AR.calib.d_alt, az: ((AR.pose.az - AR.calib.d_az) % 360 + 360) % 360 };
    var c = DevicePose.calibrate(measured, o), next = { d_az: c.d_az, d_alt: c.d_alt, d_roll: AR.calib.d_roll || 0, t: Date.now() }, chk = DevicePose.checkCalibration(next, AR.hasCompass);
    $("calModal").hidden = true; $("calDone").disabled = true;
    if (!chk.ok) { AR.msg = { t: Date.now(), text: "لم تُطبَّق المعايرة: " + chk.ar + ". تأكد أن " + objName(o) + " في وسط الشاشة تماماً ثم أعد المحاولة." }; AR.gStamp = null; return; }
    AR.calib = next; AR.smoothAz = null; AR.gStamp = null;
    try { localStorage.setItem("marsed.sky.calib", JSON.stringify(AR.calib)); } catch (e) {}
  };
  function resetCalibration() { AR.calib = { d_az: 0, d_alt: 0, d_roll: 0 }; AR.lastMatch = null; AR.smoothAz = null; AR.gStamp = null; $("fov").value = 62; $("fovVal").textContent = "62°"; try { localStorage.removeItem("marsed.sky.calib"); localStorage.removeItem("marsed.sky.fov"); } catch (e) {} }
  $("calReset").onclick = function () { resetCalibration(); $("calModal").hidden = true; };
  $("calClose").onclick = function () { $("calModal").hidden = true; };

  // Plate solve on the current camera frame.
  function runMatch() {
    var v = $("cam"); if (!v.videoWidth) { AR.msg = { t: Date.now(), text: "لا توجد صورة كاميرا للمطابقة." }; return; }
    var r = arc.getBoundingClientRect(), scale = 480 / r.width, W = 480, H = Math.round(r.height * scale);
    var off = document.createElement("canvas"); off.width = W; off.height = H; var oc = off.getContext("2d");
    // Same crop as object-fit: cover.
    var vr = v.videoWidth / v.videoHeight, cr = W / H, sw, sh, sx, sy;
    if (vr > cr) { sh = v.videoHeight; sw = sh * cr; sx = (v.videoWidth - sw) / 2; sy = 0; } else { sw = v.videoWidth; sh = sw / cr; sx = 0; sy = (v.videoHeight - sh) / 2; }
    oc.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
    var img = oc.getImageData(0, 0, W, H).data, gray = new Float32Array(W * H);
    for (var i = 0; i < W * H; i++) gray[i] = 0.299 * img[4 * i] + 0.587 * img[4 * i + 1] + 0.114 * img[4 * i + 2];
    var det = StarMatch.detect(gray, W, H, {}), fov = Number($("fov").value), pose = { alt: AR.pose.alt, az: AR.pose.az, roll: AR.pose.roll }, res = null, corr = null, nPred = 0;
    var sky = StarMatch.skyCheck(det);
    if (!sky.ok && sky.reason !== "too_few_stars") {
      AR.lastMatch = null; AR.gStamp = null;
      AR.msg = { t: Date.now(), text: sky.reason === "too_bright" ? "السماء في الصورة ساطعة (شفق أو قمر أو إنارة مدينة)، فلا تظهر نجوم كافية للمطابقة. الثقة تبقى «تقريبية» من البوصلة." : "الصورة مظلمة تماماً تقريباً (قد تكون العدسة مغطاة أو الإضاءة ضعيفة جداً). الثقة تبقى «تقريبية» من البوصلة." };
      return;
    }
    // Up to three passes: each pass re-predicts with the corrected pose, so projection distortion is absorbed.
    for (var it = 0; it < 3; it++) {
      var pred = [];
      for (var j = 0; j < S.stars.length; j++) { var s = S.stars[j]; if (s.mag > 4) break; var h = S.hor[j]; if (h.alt < 3) continue; var q = arProject(h.alt, h.az, W, H, pose, fov); if (q && q.x > 0 && q.y > 0 && q.x < W && q.y < H) pred.push({ x: q.x, y: q.y, id: j, mag: s.mag }); }
      if (!it) nPred = pred.length;
      var rr = StarMatch.solve(pred, det.sources, { tolerance: it ? 4 : 7, maxRotationDeg: 25, frame: { w: W, h: H } });
      if (!rr.ok) { if (!it) res = rr; break; }
      res = rr; corr = ArView.correct(rr.transform, pose, W, H, fov); pose = corr.pose; fov = corr.fov;
    }
    if (!corr) {
      AR.lastMatch = null;
      AR.msg = { t: Date.now(), text: res && res.reason === "too_few_stars" ? "لم تُكتشف نجوم كافية في الصورة (" + det.sources.length + " نقطة ضوئية، والمتوقع " + nPred + "). جرّب سماء أظلم، وثبّت الهاتف، وابتعد عن الأضواء." : res && res.reason === "clustered" ? "النجوم المتطابقة متجمّعة في جزء صغير من الصورة أو على خط واحد، فلا تكفي لتأكيد الاتجاه. وجّه الكاميرا إلى منطقة فيها نجوم موزعة." : "لم يُعثر على نمط نجوم متطابق بثقة. عاير أولاً على نجم لامع ليقترب الاتجاه من الصحيح، ثم أعد المحاولة." };
      return;
    }
    var cand = { d_az: AR.calib.d_az + (((pose.az - AR.pose.az + 540) % 360) - 180), d_alt: AR.calib.d_alt + (pose.alt - AR.pose.alt), d_roll: (AR.calib.d_roll || 0) + (pose.roll - AR.pose.roll), t: Date.now() }, chk2 = DevicePose.checkCalibration(cand, AR.hasCompass);
    if (!chk2.ok || !(fov >= 40 && fov <= 90)) { AR.lastMatch = null; AR.msg = { t: Date.now(), text: "تجاهلنا نتيجة المطابقة لأنها غير معقولة (" + (chk2.ok ? "مجال رؤية " + Math.round(fov) + "°" : chk2.ar) + "). الأرجح أنها طابقت أضواءً ليست نجوماً." }; AR.gStamp = null; return; }
    AR.calib = cand; AR.smoothAz = null; AR.gStamp = null;
    $("fov").value = Math.round(fov); $("fovVal").textContent = Math.round(fov) + "°";
    AR.lastMatch = { ok: true, t: Date.now(), inliers: res.inliers, err_deg: res.rms_px * fov / W };
    AR.msg = { t: Date.now(), text: "تمت المطابقة: " + SeenStars.starsAr(res.inliers) + "، خطأ المطابقة ≈ " + AR.lastMatch.err_deg.toFixed(2) + "°" + (AR.lastMatch.err_deg > 0.6 ? " (كبير؛ الثقة تبقى تقريبية)" : "") + "، وصُحّح الاتجاه ومجال الرؤية." };
    try { localStorage.setItem("marsed.sky.calib", JSON.stringify(AR.calib)); localStorage.setItem("marsed.sky.fov", $("fov").value); } catch (e) {}
    return { res: res, det: det, pose: pose, fov: fov, W: W, H: H };
  }
  $("arMatch").onclick = function () { runMatch(); };
  // «تعرّف على ما تراه الكاميرا»: one photo → plate solve → name only what was found in it.
  $("arSeen").onclick = function () {
    if (!AR.active || AR.camState !== "on") {
      // The button is always tappable: say why it cannot work yet instead of ignoring the tap.
      var why = !AR.active ? "اضغط «تشغيل الكاميرا والحساسات» أولاً." : AR.camState === "starting" ? "الكاميرا لم تبدأ بعد؛ انتظر ثوانيَ." : "الكاميرا لا تعمل: " + (AR.camErr || "") ;
      AR.msg = { t: Date.now(), text: why }; camState(why, true); return;
    }
    if (AR.seen) { AR.seen = null; AR.msg = { t: Date.now(), text: "عادت الخريطة لعرض كل النجوم المتوقعة في هذا الاتجاه." }; return; }
    var ctx = runMatch();
    if (!ctx) { AR.seen = null; return; } // runMatch already explained why (bright sky, too few stars, no pattern…)
    var pl = [];
    S.planets.forEach(function (p) { if (p.alt <= 0) return; var q = arProject(p.alt, p.az, ctx.W, ctx.H, ctx.pose, ctx.fov); if (q) pl.push({ id: p.id, x: q.x, y: q.y }); });
    AR.seen = SeenStars.build(ctx.res, ctx.det.sources.length, SeenStars.planetHits(pl, ctx.det.sources, ctx.res.matches, 6), AR.lastMatch && AR.lastMatch.err_deg, Date.now());
    AR.msg = AR.seen ? { t: Date.now(), text: "تُعرض الآن الأجرام التي ظهرت في صورتك فقط." } : AR.msg;
  };

  // ---------- boot ----------
  function getJson(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  Promise.all([getJson("../data/sky/stars.json"), getJson("../data/sky/constellations.json"), getJson("../config/sky-names-ar.json"), getJson("../vendor/wmm/2025/wmm-2025.json").catch(function () { return null; })])
    .then(function (r) {
      S.stars = E.loadCatalog(r[0]); S.cons = r[1].constellations; S.names = r[2]; S.wmm = r[3]; S.index = E.searchIndex(S.stars, S.names);
      return choosePlace();
    }).catch(function (err) { status("تعذّر تحميل فهرس النجوم: " + (err && err.message ? err.message : err) + ". تحقق من الاتصال ثم أعد تحميل الصفحة.", true); });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () {});
  window.SkyApp = { S: S, AR: AR, select: select, refresh: refresh, setObserver: setObserver };
})();
