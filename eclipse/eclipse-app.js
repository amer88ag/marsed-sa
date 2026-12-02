// «الكسوف والخسوف»: next eclipse from the chosen city, animated (computed frames) with a countdown.
(function () {
  "use strict";
  var X = Astro, $ = X.$, f = X.f, t = X.t, A = Astronomy;
  var S = { place: null, ev: null, frames: [], timer: null, cd: null };
  var picker = X.placePicker("place", "marsed.eclipse.place", function (p) { S.place = p; run(); });
  $("kind").onchange = run;

  function run() {
    var obs = new A.Observer(S.place.lat, S.place.lon, 0), n = EclipseSim.next(obs, new Date()), kind = $("kind").value;
    stop(); if (S.cd) { clearInterval(S.cd); S.cd = null; } $("card").hidden = false;
    if (kind === "solar") {
      var s = n.solar; if (!s) { none("لا يوجد كسوف مرئي من موقعك ضمن نطاق البحث"); return; }
      var half = Math.max(20, (Date.parse(s.end) - Date.parse(s.begin)) / 120000 + 8);
      S.ev = { kind: "solar", peak: s.peak, start: s.begin, end: s.end, title: "كسوف الشمس " + ({ partial: "الجزئي", annular: "الحلقي", total: "الكلي" }[s.kind]) + " — " + S.place.name };
      S.frames = EclipseSim.solarSequence(obs, s.peak, half, 120);
      $("facts").innerHTML = "يبدأ " + X.dt(s.begin) + " · الذروة " + X.dt(s.peak) + " · ينتهي " + X.dt(s.end) + "<br>نسبة الحجب عند الذروة " + Math.round(s.obscuration * 100) + "٪ · ارتفاع الشمس " + f(s.sun_alt_peak, 0) + "°" +
        (s.total_begin ? "<br><b>الكلي من " + t(s.total_begin) + " إلى " + t(s.total_end) + " (" + Math.round((Date.parse(s.total_end) - Date.parse(s.total_begin)) / 1000) + " ثانية)</b>" : "");
    } else {
      var l = n.lunar; if (!l) { none("لا يوجد خسوف ضمن نطاق البحث"); return; }
      var halfL = l.half_penumbral_min + 15;
      S.ev = { kind: "lunar", peak: l.peak, start: new Date(Date.parse(l.peak) - l.half_penumbral_min * 60000).toISOString(), end: new Date(Date.parse(l.peak) + l.half_penumbral_min * 60000).toISOString(), title: "خسوف القمر " + ({ penumbral: "شبه الظلي", partial: "الجزئي", total: "الكلي" }[l.kind]) };
      S.frames = EclipseSim.lunarSequence(obs, l.peak, halfL, 120);
      var pk = EclipseSim.lunarFrame(new Date(l.peak), obs);
      $("facts").innerHTML = "الذروة " + X.dt(l.peak) + (l.kind === "penumbral" ? " · القدر شبه الظلي " + f(pk.penumbral_magnitude, 3) + " (خفوت طفيف يصعب ملاحظته بالعين)" : " · القدر الظلي " + f(pk.umbral_magnitude, 3)) + (l.half_total_min ? " · الكلي " + Math.round(2 * l.half_total_min) + " دقيقة" : "") + "<br>من " + S.place.name + ": القمر عند الذروة " + (pk.moon_up ? "فوق الأفق (" + f(pk.moon.alt, 0) + "°)" : "<b>تحت الأفق — لا يُرى الخسوف عند الذروة</b>");
    }
    $("title").textContent = S.ev.title;
    $("scrub").max = S.frames.length - 1; $("scrub").value = Math.floor(S.frames.length / 2);
    draw(); countdown(); S.cd = setInterval(countdown, 1000);
    X.status("محسوب لـ " + S.place.name);
  }

  function none(msg) { S.ev = null; S.frames = []; $("title").textContent = msg; $("count").textContent = ""; $("facts").textContent = ""; $("frameInfo").textContent = ""; var c = $("sim"); c.getContext("2d").clearRect(0, 0, c.width, c.height); X.status("محسوب لـ " + S.place.name); }
  function countdown() {
    if (!S.ev) return;
    var ms = Date.parse(S.ev.start) - Date.now();
    if (ms <= 0) { $("count").textContent = Date.now() < Date.parse(S.ev.end) ? "الحدث جارٍ الآن" : "انتهى"; return; }
    var d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
    $("count").textContent = "بعد " + d + " يوم " + h + " س " + m + " د " + s + " ث";
  }

  function draw() {
    if (!S.frames.length) return;
    var i = Number($("scrub").value), fr = S.frames[i], c = $("sim"), x = c.getContext("2d"), W = c.width, H = c.height;
    x.fillStyle = "#02060f"; x.fillRect(0, 0, W, H);
    if (S.ev.kind === "solar") {
      var sc = W * 0.28 / fr.sun.r, cx = W / 2, cy = H / 2, up = fr.sun_up;
      x.fillStyle = up ? "#0d2a55" : "#02060f"; x.fillRect(0, 0, W, H);
      // Corona glimpse only near totality.
      if (fr.obscuration > 0.99) { var g = x.createRadialGradient(cx, cy, fr.sun.r * sc, cx, cy, fr.sun.r * sc * 2.4); g.addColorStop(0, "rgba(255,255,255,.75)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, W, H); }
      x.fillStyle = "#ffe08a"; x.beginPath(); x.arc(cx, cy, fr.sun.r * sc, 0, 7); x.fill();
      // Sky view: east is left of north for an observer looking at the sky.
      x.fillStyle = up ? "#0d2a55" : "#02060f"; x.beginPath(); x.arc(cx - fr.moon.dx * sc, cy - fr.moon.dy * sc, fr.moon.r * sc, 0, 7); x.fill();
      $("frameInfo").textContent = t(fr.time) + " · الحجب " + Math.round(fr.obscuration * 100) + "٪ · ارتفاع الشمس " + f(fr.sun.alt, 0) + "°" + (up ? "" : " (تحت الأفق)");
    } else {
      var s2 = W * 0.36 / fr.shadow.penumbra, c2 = W / 2;
      x.fillStyle = "rgba(120,120,140,.25)"; x.beginPath(); x.arc(c2, c2, fr.shadow.penumbra * s2, 0, 7); x.fill();
      x.fillStyle = "rgba(60,20,20,.55)"; x.beginPath(); x.arc(c2, c2, fr.shadow.umbra * s2, 0, 7); x.fill();
      var mx = c2 - fr.moon.dx * s2, my = c2 - fr.moon.dy * s2, mr = fr.moon.r * s2;
      var depth = Math.max(0, Math.min(1, fr.umbral_magnitude)), red = fr.umbral_magnitude >= 1;
      x.fillStyle = red ? "#8a3a24" : "#e9e4d8"; x.beginPath(); x.arc(mx, my, mr, 0, 7); x.fill();
      if (!red && depth > 0) { x.save(); x.beginPath(); x.arc(mx, my, mr, 0, 7); x.clip(); x.fillStyle = "rgba(90,30,20,.92)"; x.beginPath(); x.arc(c2, c2, fr.shadow.umbra * s2, 0, 7); x.fill(); x.restore(); }
      if (fr.penumbral_magnitude > 0 && !red) { x.fillStyle = "rgba(0,0,0," + Math.min(0.35, fr.penumbral_magnitude * 0.25) + ")"; x.beginPath(); x.arc(mx, my, mr, 0, 7); x.fill(); }
      x.strokeStyle = "rgba(255,255,255,.3)"; x.setLineDash([4, 4]); x.beginPath(); x.arc(c2, c2, fr.shadow.penumbra * s2, 0, 7); x.stroke(); x.setLineDash([]);
      x.fillStyle = "#a9b8d6"; x.font = "13px sans-serif"; x.textAlign = "center"; x.fillText("ظل الأرض", c2, c2 + fr.shadow.umbra * s2 - 8); x.fillText("شبه الظل", c2, c2 + fr.shadow.penumbra * s2 - 8);
      $("frameInfo").textContent = t(fr.time) + " · القدر الظلي " + f(Math.max(0, fr.umbral_magnitude), 2) + " · القمر " + (fr.moon_up ? "فوق الأفق" : "تحت الأفق من موقعك");
    }
  }
  $("scrub").oninput = function () { stop(); draw(); };
  function stop() { if (S.timer) { clearInterval(S.timer); S.timer = null; $("play").textContent = "تشغيل"; } }
  $("play").onclick = function () {
    if (S.timer) { stop(); return; }
    if (!S.frames.length) return;
    if (Number($("scrub").value) >= S.frames.length - 1) $("scrub").value = 0;
    $("play").textContent = "إيقاف";
    S.timer = setInterval(function () { var v = Number($("scrub").value) + 1; if (v >= S.frames.length) { stop(); return; } $("scrub").value = v; draw(); }, 80);
  };
  $("ics").onclick = function () { if (!S.ev) return; X.download("eclipse.ics", SkyEvents.ics([{ start: S.ev.start, end: S.ev.end, kind: "eclipse", title_ar: S.ev.title, detail_ar: S.place.name + " — لا تنظر إلى الشمس دون نظارة كسوف معتمدة" }], "كسوف وخسوف"), "text/calendar"); };
  picker.choose();
})();
