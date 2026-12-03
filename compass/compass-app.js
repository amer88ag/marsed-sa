// «البوصلة والقبلة»: true-north compass, Qibla, Sun/Moon markers, calibration on the Sun's shadow or the Moon.
// Everything is computed on the device; sensor readings and the location are not sent anywhere.
(function () {
  "use strict";
  var X = Astro, $ = X.$, f = X.f, C = Compass, E = SkyEngine;
  var CAL_KEY = "marsed.compass.cal", CAL_HOURS = 6;
  var S = { place: null, decl: 0, declValid: false, wmm: null, raw: null, mode: null, iosOff: null, iosAcc: null, smooth: null, hist: [], cal: loadCal(), ref: "true", started: false, hasNorth: false, lastEvent: 0, sun: null, moon: null };

  function loadCal() { try { var c = JSON.parse(localStorage.getItem(CAL_KEY)); if (c && Date.now() - c.t < CAL_HOURS * 3600000) return c; } catch (e) {} return null; }
  function saveCal(c) { S.cal = c; try { if (c) localStorage.setItem(CAL_KEY, JSON.stringify(c)); else localStorage.removeItem(CAL_KEY); } catch (e) {} renderCal(); }

  var picker = X.placePicker("place", "marsed.compass.place", function (p) {
    S.place = p;
    var d = S.wmm ? MagneticDeclination.compute(S.wmm, p.lat, p.lon, 0, new Date()) : null;
    S.decl = d ? d.declination_deg : 0; S.declValid = !!(d && d.valid);
    if (!S.wmm) { ref("mag"); $("refTrue").disabled = true; }
    bodies(); drawRose(); renderCal(); if (GN && GN.sats) renderGnss();
    X.status("الموقع: " + p.name + (S.wmm ? " · الانحراف المغناطيسي " + f(Math.abs(S.decl), 1) + "° " + (S.decl >= 0 ? "شرقاً" : "غرباً") : " · تعذّر تحميل نموذج الانحراف؛ يُعرض الشمال المغناطيسي فقط"));
  });
  function bodies() {
    var fr = E.frame(new Date(), E.observer(S.place.lat, S.place.lon, 0));
    S.sun = E.sun(fr); S.moon = E.moon(fr);
  }
  setInterval(function () { if (S.place) { bodies(); renderCal(); } }, 30000);

  // ---------- sensors ----------
  function onOrient(e) {
    if (e.alpha === null || e.beta === null) return;
    var sa = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    var r = C.rawHeading(e.alpha, e.beta, e.gamma, sa); if (!r) return;
    S.mode = r.mode; S.lastEvent = Date.now();
    if (r.heading === null) { S.raw = null; return; }
    var mag;
    if (typeof e.webkitCompassHeading === "number" && isFinite(e.webkitCompassHeading)) {
      var io = DevicePose.iosOffset(e.alpha, e.beta, e.gamma, e.webkitCompassHeading);
      if (io !== null) S.iosOff = S.iosOff === null ? io : DevicePose.smoothAngle(S.iosOff + 180, io + 180, 0.15) - 180;
      S.iosAcc = typeof e.webkitCompassAccuracy === "number" ? e.webkitCompassAccuracy : null;
      S.hasNorth = true; mag = C.wrap(r.heading + (S.iosOff || 0));
    } else if (e.absolute || e.type === "deviceorientationabsolute") { S.hasNorth = true; mag = r.heading; }
    else { S.hasNorth = false; mag = r.heading; }
    S.raw = mag;
    S.hist.push(mag); if (S.hist.length > 30) S.hist.shift();
  }
  $("start").onclick = function () {
    var ask = typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function" ? DeviceOrientationEvent.requestPermission().catch(function () { return "denied"; }) : Promise.resolve("granted");
    ask.then(function (st) {
      if (st !== "granted") { X.status("لم يُسمح بالوصول إلى حساسات الحركة؛ فعّلها من إعدادات المتصفح.", true); return; }
      if ("ondeviceorientationabsolute" in window) window.addEventListener("deviceorientationabsolute", onOrient); else window.addEventListener("deviceorientation", onOrient);
      S.started = true; $("start").hidden = true;
      setTimeout(function () { if (!S.lastEvent) X.status("لا تصل قراءات من الحساسات. هذا الجهاز أو المتصفح لا يدعم البوصلة (أجهزة الكمبيوتر غالباً بلا بوصلة).", true); }, 2500);
      loop();
    });
  };

  // Heading shown: magnetic (+ declination for true north) + calibration.
  function heading() {
    if (S.raw === null) return null;
    var t = C.wrap(S.raw + S.decl + (S.cal ? S.cal.offset : 0));
    return S.ref === "true" ? t : C.wrap(t - S.decl);
  }
  function loop() {
    var h = heading();
    if (h !== null) {
      S.smooth = DevicePose.smoothAngle(S.smooth, h, 0.2);
      var v = S.smooth;
      $("rose").setAttribute("transform", "rotate(" + (-v).toFixed(2) + ")");
      $("hdg").textContent = Math.round(v) + "°";
      $("hdgName").textContent = C.name16(v) + (S.ref === "true" ? " (حقيقي)" : " (مغناطيسي)");
      var q = qiblaRef(), d = C.diff(q, v);
      var u = qiblaUnc(), tol = Math.max(2, u);
      if (u > 10) $("qline").innerHTML = "<b>القبلة غير متاحة بدقة هنا.</b><br><span class=\"sub-txt\">أنت قريب جداً من الكعبة، وتقريب الموقع لنحو 11 كم (لحماية خصوصيتك) يجعل الاتجاه يختلف حتى " + Math.round(u) + "°. اعتمد على قبلة المسجد أو اختر مدينة من القائمة.</span>";
      else $("qline").innerHTML = "القبلة: <b>" + f(q, 1) + "°</b>" + (u >= 0.1 ? " <span class=\"sub-txt\">(±" + f(u, 1) + "°)</span>" : "") + " — " + (Math.abs(d) <= tol ? "<span class=\"lock\">أنت متجه إلى القبلة ✓</span>" : "استدر " + (d > 0 ? "يميناً " : "يساراً ") + Math.round(Math.abs(d)) + "°") +
        (S.place.approximate ? "<br><span class=\"sub-txt\">" + (u >= 2 ? "<b>تنبيه:</b> قربك من مكة يكبّر أثر تقريب الموقع (لحماية خصوصيتك يُقرّب لنحو 11 كم)، فقد يختلف الاتجاه حتى " + f(u, 1) + "°. قارنه بقبلة مسجد قريب." : "الخطأ المحتمل بسبب تقريب الموقع ±" + f(u, 1) + "°") + "</span>" : "<br><span class=\"sub-txt\">محسوبة لمركز " + X.esc(S.place.name) + "؛ اختر «موقعي الحالي» إن كنت بعيداً عن المركز.</span>");
      var spread = C.circularStd(S.hist), qu = C.quality(S.iosAcc, spread);
      $("info").textContent = (S.mode === "flat" ? "الجوال مسطح: الاتجاه هو أعلى الجوال" : "الجوال مرفوع: الاتجاه هو ما تنظر إليه الكاميرا") + " · الانحراف المغناطيسي " + f(S.decl, 1) + "°" + (S.cal ? " · معايرة مطبّقة " + (S.cal.offset >= 0 ? "+" : "") + f(S.cal.offset, 1) + "°" : "");
      $("quality").innerHTML = "<span class=\"badge lvl-" + qu.id + "\">" + X.esc(qu.ar) + "</span>" + (S.hasNorth ? "" : "<br><b>هذا المتصفح لا يعطي اتجاهاً مرجعه الشمال</b>؛ الاتجاه نسبي إلى أن تعايِر بالظل أو القمر.");
    } else if (S.lastEvent) { $("hdg").textContent = "—°"; $("hdgName").textContent = "وجّه الجوال أفقياً أو ارفعه أمامك"; }
    requestAnimationFrame(loop);
  }
  function qiblaUnc() { if (S.uncFor !== S.place) { S.uncFor = S.place; S.unc = S.place.approximate ? C.qiblaUncertainty(S.place.lat, S.place.lon, 0.05) : 0; } return S.unc; }
  function qiblaRef() { var q = C.qibla(S.place.lat, S.place.lon); return S.ref === "true" ? q : C.wrap(q - S.decl); }
  function ref(v) { S.ref = v; $("refTrue").setAttribute("aria-pressed", v === "true"); $("refMag").setAttribute("aria-pressed", v === "mag"); drawRose(); }
  $("refTrue").onclick = function () { ref("true"); }; $("refMag").onclick = function () { ref("mag"); };

  // ---------- dial ----------
  function drawRose() {
    if (!S.place) return;
    var g = "<circle r=\"150\" fill=\"#0b1426\" stroke=\"#2a3b5e\" stroke-width=\"2\"/>";
    for (var a = 0; a < 360; a += 5) { var long = a % 30 === 0, r1 = long ? 128 : 136, rad = a * Math.PI / 180; g += "<line x1=\"" + (Math.sin(rad) * r1).toFixed(1) + "\" y1=\"" + (-Math.cos(rad) * r1).toFixed(1) + "\" x2=\"" + (Math.sin(rad) * 146).toFixed(1) + "\" y2=\"" + (-Math.cos(rad) * 146).toFixed(1) + "\" stroke=\"" + (long ? "#cfe0ff" : "#5f7398") + "\" stroke-width=\"" + (long ? 2 : 1) + "\"/>"; }
    [[0, "ش", "#ff4d6d"], [90, "ق", "#e8eefc"], [180, "ج", "#e8eefc"], [270, "غ", "#e8eefc"]].forEach(function (c) { var rad = c[0] * Math.PI / 180; g += "<text x=\"" + (Math.sin(rad) * 108).toFixed(1) + "\" y=\"" + (-Math.cos(rad) * 108 + 8).toFixed(1) + "\" fill=\"" + c[2] + "\" font-size=\"24\" font-weight=\"700\" text-anchor=\"middle\" transform=\"rotate(" + c[0] + " " + (Math.sin(rad) * 108).toFixed(1) + " " + (-Math.cos(rad) * 108).toFixed(1) + ")\">" + c[1] + "</text>"; });
    for (var b = 30; b < 360; b += 30) if (b % 90) { var rb = b * Math.PI / 180; g += "<text x=\"" + (Math.sin(rb) * 112).toFixed(1) + "\" y=\"" + (-Math.cos(rb) * 112 + 4).toFixed(1) + "\" fill=\"#8fa3c7\" font-size=\"11\" text-anchor=\"middle\">" + b + "</text>"; }
    // Qibla, Sun, Moon markers (their true azimuths, shown in the chosen reference).
    var shift = S.ref === "true" ? 0 : -S.decl;
    function mark(az, sym, col, label, dim) { var rad = (az + shift) * Math.PI / 180, x = Math.sin(rad) * 80, y = -Math.cos(rad) * 80; return "<g opacity=\"" + (dim ? 0.35 : 1) + "\"><line x1=\"0\" y1=\"0\" x2=\"" + x.toFixed(1) + "\" y2=\"" + y.toFixed(1) + "\" stroke=\"" + col + "\" stroke-width=\"2\" stroke-dasharray=\"" + (label === "القبلة" ? "0" : "3 3") + "\"/><text x=\"" + x.toFixed(1) + "\" y=\"" + (y + 6).toFixed(1) + "\" font-size=\"18\" text-anchor=\"middle\">" + sym + "</text></g>"; }
    if (qiblaUnc() <= 10) g += mark(C.qibla(S.place.lat, S.place.lon), "🕋", "#5fe39a", "القبلة", false);
    if (S.sun) g += mark(S.sun.az, "☀", "#ffcf5a", "الشمس", S.sun.alt < 0);
    if (S.moon) g += mark(S.moon.az, "☾", "#e9e4d8", "القمر", S.moon.alt < 0);
    if (S.ref === "true" && Math.abs(S.decl) >= 0.5) { var rm = S.decl * Math.PI / 180; g += "<line x1=\"" + (Math.sin(rm) * 118).toFixed(1) + "\" y1=\"" + (-Math.cos(rm) * 118).toFixed(1) + "\" x2=\"" + (Math.sin(rm) * 150).toFixed(1) + "\" y2=\"" + (-Math.cos(rm) * 150).toFixed(1) + "\" stroke=\"#7cc4ff\" stroke-width=\"3\"/>"; }
    g += "<circle r=\"4\" fill=\"#e8eefc\"/>";
    $("rose").innerHTML = g;
  }

  // ---------- calibration ----------
  function renderCal() {
    if (!S.place || !S.sun) return;
    var sunOk = S.sun.alt > 5, moonOk = S.moon.alt > 5;
    $("calShadow").innerHTML = "<b>بظل الشمس</b> — " + (sunOk ? "ضع الجوال مسطحاً على أرض مستوية بجانب ظل عمود أو جدار رأسي، واجعل <b>أعلى الجوال</b> باتجاه امتداد الظل (بعيداً عن الشمس)، ثم اضغط. لا تنظر إلى الشمس.<div class=\"row\" style=\"margin-top:6px\"><button type=\"button\" id=\"calS\">عايِر بالظل الآن</button></div>" : "<span class=\"sub-txt\">الشمس منخفضة أو تحت الأفق الآن (ارتفاعها " + f(S.sun.alt, 0) + "°).</span>");
    $("calMoon").innerHTML = "<b>بالقمر</b> — " + (moonOk ? "ارفع الجوال ووجّه الكاميرا الخلفية إلى القمر بحيث يكون أمامك تماماً، ثم اضغط. القمر الآن جهة " + E.compassAr(S.moon.az) + " على ارتفاع " + f(S.moon.alt, 0) + "°.<div class=\"row\" style=\"margin-top:6px\"><button type=\"button\" id=\"calM\">عايِر بالقمر الآن</button></div>" : "<span class=\"sub-txt\">القمر تحت الأفق أو منخفض جداً الآن.</span>");
    $("calState").textContent = S.cal ? "معايرة مطبّقة (" + (S.cal.kind === "shadow" ? "بالظل" : "بالقمر") + "): " + (S.cal.offset >= 0 ? "+" : "") + f(S.cal.offset, 1) + "°، تنتهي بعد " + Math.max(0, Math.round((S.cal.t + CAL_HOURS * 3600000 - Date.now()) / 60000)) + " دقيقة. أعد المعايرة إذا غيّرت مكانك أو غطاء الجوال." : "لا توجد معايرة؛ تُستخدم قراءة البوصلة كما هي.";
    var bs = $("calS"); if (bs) bs.onclick = function () { calibrate("shadow"); };
    var bm = $("calM"); if (bm) bm.onclick = function () { calibrate("moon"); };
  }
  function calibrate(kind) {
    if (S.raw === null) { X.status("شغّل البوصلة أولاً.", true); return; }
    if (kind === "shadow" && S.mode !== "flat") { X.status("للمعايرة بالظل ضع الجوال مسطحاً.", true); return; }
    if (kind === "moon" && S.mode !== "upright") { X.status("للمعايرة بالقمر ارفع الجوال ووجّه الكاميرا إلى القمر.", true); return; }
    bodies();
    var measuredTrue = C.wrap(S.raw + S.decl), refAz = C.referenceAzimuth(kind, S.sun.az, S.moon.az);
    var off = C.calibrationOffset(measuredTrue, refAz);
    if (Math.abs(off) > 45) { X.status("الفرق " + Math.round(off) + "° كبير جداً؛ تأكد من الاتجاه وأعد المحاولة بعيداً عن المعادن.", true); return; }
    saveCal({ kind: kind, offset: off, t: Date.now() }); S.smooth = null;
    X.status("تمت المعايرة: صُحّحت البوصلة بمقدار " + (off >= 0 ? "+" : "") + f(off, 1) + "°.");
  }
  $("calReset").onclick = function () { saveCal(null); S.smooth = null; };

  // ---------- navigation satellites (computed) ----------
  var GN = { sats: null, info: null, timer: null };
  $("gnssBtn").onclick = function () {
    var b = $("gnssBtn"); b.disabled = true; b.textContent = "جارٍ تحميل المدارات…";
    SatRadar.loadGroup("gnss").then(function (g) {
      GN.sats = g.satellites; GN.info = g; b.hidden = true; renderGnss();
      GN.timer = setInterval(renderGnss, 10000);
    }).catch(function (e) { b.disabled = false; b.textContent = "إعادة المحاولة"; $("gnss").innerHTML = "<p class=\"sub-txt\" style=\"color:#ffb4a8\">تعذّر تحميل مدارات أقمار الملاحة: " + X.esc(e.message) + "</p>"; });
  };
  function renderGnss() {
    if (!GN.sats || !S.place) return;
    var now = new Date(), obs = { lat: S.place.lat, lon: S.place.lon, height_m: 0 }, up = [];
    GN.sats.forEach(function (sat) {
      var p = SatRadar.positionAt(sat, now, obs); if (!p || !(p.elevation_deg > 0)) return;
      var c = GnssSky.classify(sat.name); up.push({ name: sat.name, id: sat.id, system: c.system, prn: c.prn, el: p.elevation_deg, az: p.azimuth_deg, age: SatRadar.epochAgeDays(sat, now) });
    });
    up.sort(function (a, b) { return b.el - a.el; });
    var cnt = GnssSky.counts(up, 0), cnt10 = GnssSky.counts(up, 10), all = GnssSky.dop(up, 10), gps = GnssSky.dop(up.filter(function (s) { return s.system === "gps"; }), 10);
    var lab = GnssSky.dopLabel(all.hdop), rot = S.smooth !== null && S.lastEvent ? -S.smooth : 0;
    // Sky plot: centre = overhead, edge = horizon; turns with the compass when it is running.
    var svg = "<svg id=\"skyplot\" viewBox=\"-110 -110 220 220\" aria-label=\"مواقع أقمار الملاحة في السماء\"><g transform=\"rotate(" + rot.toFixed(1) + ")\"><circle r=\"100\" fill=\"#0b1426\" stroke=\"#2a3b5e\"/><circle r=\"66.7\" fill=\"none\" stroke=\"#22304d\"/><circle r=\"33.3\" fill=\"none\" stroke=\"#22304d\"/><circle r=\"88.9\" fill=\"none\" stroke=\"#3a2a2a\" stroke-dasharray=\"3 3\"/>";
    [[0, "ش", "#ff4d6d"], [90, "ق", "#cfe0ff"], [180, "ج", "#cfe0ff"], [270, "غ", "#cfe0ff"]].forEach(function (c) { var r = c[0] * Math.PI / 180; svg += "<text x=\"" + (Math.sin(r) * 92).toFixed(1) + "\" y=\"" + (-Math.cos(r) * 92 + 4).toFixed(1) + "\" font-size=\"11\" font-weight=\"700\" fill=\"" + c[2] + "\" text-anchor=\"middle\">" + c[1] + "</text>"; });
    up.forEach(function (s) { var r = (90 - s.el) / 90 * 100, a = s.az * Math.PI / 180, x = Math.sin(a) * r, y = -Math.cos(a) * r, col = GnssSky.SYSTEMS[s.system].color; svg += "<circle cx=\"" + x.toFixed(1) + "\" cy=\"" + y.toFixed(1) + "\" r=\"" + (s.el >= 10 ? 5 : 3.5) + "\" fill=\"" + col + "\" opacity=\"" + (s.el >= 10 ? 1 : 0.45) + "\"/>" + (s.prn ? "<text x=\"" + (x + 7).toFixed(1) + "\" y=\"" + (y + 3).toFixed(1) + "\" font-size=\"7\" fill=\"#cfe0ff\">" + s.prn + "</text>" : ""); });
    svg += "</g></svg>";
    var legend = "<div class=\"gl\">" + Object.keys(GnssSky.SYSTEMS).filter(function (k) { return cnt[k]; }).map(function (k) { return "<span><i style=\"background:" + GnssSky.SYSTEMS[k].color + "\"></i>" + GnssSky.SYSTEMS[k].ar + ": " + cnt10[k] + (cnt[k] !== cnt10[k] ? " (+" + (cnt[k] - cnt10[k]) + " منخفض)" : "") + "</span>"; }).join("") + "</div>";
    var acc = S.place.gps_accuracy_m ? "دقة موقعك كما يذكرها جهازك: <b>±" + (S.place.gps_accuracy_m >= 1000 ? (S.place.gps_accuracy_m / 1000).toFixed(1) + " كم" : S.place.gps_accuracy_m + " م") + "</b> (قبل تقريب الموقع للخصوصية)." : "دقة جهازك تظهر عند اختيار «موقعي الحالي».";
    var maxAge = Math.max.apply(null, GN.sats.map(function (s) { return SatRadar.epochAgeDays(s, now); }));
    $("gnss").innerHTML = "<p class=\"big\" style=\"text-align:center;font-size:34px;margin:6px 0\">" + all.n + " <small>قمراً فوق 10°</small></p>" + legend + svg +
      "<p class=\"sub-txt\" style=\"text-align:center\">الدوائر: 30° و60° فوق الأفق؛ المتقطعة = 10° (الأقمار تحتها باهتة لأن المباني والتضاريس تحجبها غالباً)." + (rot ? " الرسم يدور مع البوصلة." : " الشمال إلى الأعلى.") + "</p>" +
      "<p style=\"text-align:center;margin:6px 0\">جودة التوزيع الهندسي (HDOP): <b>" + f(all.hdop, 2) + "</b> <span class=\"badge lvl-" + lab.id + "\">" + lab.ar + "</span><br><span class=\"sub-txt\">بكل الأنظمة: PDOP " + f(all.pdop, 2) + " · VDOP " + f(all.vdop, 2) + " · GPS وحده: HDOP " + f(gps.hdop, 2) + " (" + gps.n + " أقمار)</span></p>" +
      "<p class=\"sub-txt\">كلما صغُر DOP كانت الأقمار موزعة أفضل حولك. الخطأ المتوقع ≈ DOP × خطأ قياس المسافة لكل قمر، وهذا الأخير يختلف بين الأجهزة والأماكن (أكبر بين المباني العالية وداخلها)، لذلك لا نحوّله إلى أمتار. " + acc + "</p>" +
      "<details><summary>قائمة الأقمار (" + up.length + ")</summary><table><tr><th>القمر</th><th>النظام</th><th>الارتفاع</th><th>الاتجاه</th></tr>" + up.map(function (s) { return "<tr><td dir=\"ltr\" style=\"text-align:right\">" + X.esc(s.name) + "</td><td>" + GnssSky.SYSTEMS[s.system].ar + "</td><td>" + f(s.el, 0) + "°</td><td>" + E.compassAr(s.az) + "</td></tr>"; }).join("") + "</table></details>" +
      "<p class=\"sub-txt\">قوة الإشارة لكل قمر: <b>غير متاحة في المتصفح</b>. عمر بيانات المدارات حتى " + f(maxAge, 1) + " يوم" + (GN.info.state === "stale" ? " (نسخة محفوظة لتعذّر التحديث)" : "") + ". المواقع محسوبة لموقع الحساب المقرّب، والفرق مع موقعك الدقيق لا يُذكر لهذه الأقمار البعيدة (نحو 20,000 كم).</p>";
  }

  fetch("../vendor/wmm/2025/wmm-2025.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (m) { S.wmm = m; }).catch(function () { S.wmm = null; })
    .then(function () { picker.choose(); });
})();
