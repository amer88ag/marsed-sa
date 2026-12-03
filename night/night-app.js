// «الليلة»: night-quality score, ISS passes, upcoming events, darker places nearby.
(function () {
  "use strict";
  var X = Astro, $ = X.$, esc = X.esc, f = X.f, t = X.t, dt = X.dt;
  var S = { place: null, obs: null, passes: [], token: 0 };
  var COMPASS = SkyEngine.compassAr;

  var picker = X.placePicker("place", "marsed.night.place", function (p) { S.place = p; S.obs = SkyEngine.observer(p.lat, p.lon, 0); load(); });

  function load() {
    var tok = ++S.token, p = S.place;
    X.status("الموقع: " + p.name + " · جارٍ جلب التوقعات وحساب الليلة…");
    renderEvents(); loadIss(tok);
    $("dark").innerHTML = "";
    Promise.all([HttpClient.request(NightQuality.forecastUrl(p.lat, p.lon), { timeoutMs: 20000 }), HttpClient.request(NightQuality.airUrl(p.lat, p.lon), { timeoutMs: 20000 }).catch(function () { return null; })])
      .then(function (r) {
        if (tok !== S.token) return;
        var rows = NightQuality.hourly(r[0], r[1], S.obs), n = NightQuality.night(rows, new Date());
        renderScore(n, !!r[1]);
        X.status("الموقع: " + p.name + " · توقعات Open-Meteo" + (r[1] ? "" : " (بيانات الغبار غير متاحة الآن)"));
      }).catch(function (e) { if (tok !== S.token) return; $("scoreCard").hidden = true; X.status("تعذّر جلب توقعات الطقس: " + HttpClient.describeError(e) + ". لا يُعرض تقييم بديل.", true); });
  }

  // ---------- 1) night quality ----------
  function renderScore(n, hasAir) {
    $("scoreCard").hidden = false;
    if (!n.hours.length) { $("avg").innerHTML = "—<small>/10</small>"; $("avgLabel").textContent = "لا توجد ساعات مظلمة في نطاق التوقعات"; $("bars").innerHTML = ""; $("barsX").innerHTML = ""; $("hours").innerHTML = ""; $("bestLine").textContent = ""; return; }
    $("avg").innerHTML = f(n.average, 1) + "<small>/10</small>";
    $("avgLabel").textContent = n.label.ar + " (متوسط الساعات المظلمة)"; $("avgLabel").className = "badge lvl-" + n.label.id;
    $("bestLine").textContent = n.best ? "أفضل ساعة: " + t(n.best.time) + " بتقييم " + f(n.best.score, 1) + (NightQuality.mainReason(n.best) ? " · العامل الأكبر: " + NightQuality.mainReason(n.best) : "") : "";
    $("bars").innerHTML = n.hours.map(function (h) { return "<div title=\"" + t(h.time) + "\" class=\"" + (n.best && h.time === n.best.time ? "best" : "") + "\" style=\"height:" + Math.max(2, (h.score || 0) * 9) + "px\"></div>"; }).join("");
    $("barsX").innerHTML = n.hours.map(function (h, i) { return "<span>" + (i % 2 ? "" : t(h.time).slice(0, 2)) + "</span>"; }).join("");
    $("hours").innerHTML = "<table><tr><th>الساعة</th><th>التقييم</th><th>الغيوم</th><th>الغبار (AOD)</th><th>الرطوبة</th><th>القمر</th></tr>" + n.hours.map(function (h) {
      var F = h.factors; return "<tr><td>" + t(h.time) + "</td><td><b>" + f(h.score, 1) + "</b></td><td>" + f(F.cloud.value, 0) + "٪</td><td>" + (F.aod.value === null ? "—" : f(F.aod.value, 2)) + "</td><td>" + f(F.humidity.value, 0) + "٪</td><td>" + (h.moon_alt > 0 ? Math.round(h.moon_ill * 100) + "٪ فوق الأفق" : "تحت الأفق") + "</td></tr>";
    }).join("") + "</table>" + (hasAir ? "" : "<p class=\"sub-txt\">لم يُحتسب الغبار لعدم توفر بياناته.</p>");
  }

  // ---------- 3) ISS passes ----------
  function loadIss(tok) {
    $("iss").innerHTML = "<p class=\"sub-txt\">جارٍ حساب المرورات…</p>"; $("issIcs").disabled = true; $("issAlert").disabled = true;
    SatRadar.loadGroup("stations").then(function (g) {
      if (tok !== S.token) return;
      var iss = g.satellites.filter(function (s) { return String(s.id) === "25544"; })[0];
      if (!iss) { $("iss").innerHTML = "<p class=\"sub-txt\">لم تُوجد عناصر محطة الفضاء الدولية في بيانات CelesTrak.</p>"; return; }
      var obs = { lat: S.place.lat, lon: S.place.lon, alt_km: 0 }, from = new Date(), list = [], cursor = from;
      for (var i = 0; i < 40 && cursor - from < 5 * 86400000; i++) {
        var p = SatRadar.nextPass(iss, obs, cursor, 24, 10); if (!p || !p.set) break;
        var v = SatRadar.passVisibility(iss, obs, p, 10);
        if (v && v.visible) list.push({ pass: p, vis: v, start_dir: COMPASS(SatRadar.positionAt(iss, new Date(v.start), obs).azimuth_deg), end_dir: COMPASS(SatRadar.positionAt(iss, new Date(v.end), obs).azimuth_deg) });
        cursor = new Date(Date.parse(p.set) + 60000);
      }
      S.passes = list; var age = SatRadar.epochAgeDays(iss, from);
      $("iss").innerHTML = (list.length ? "<table><tr><th>البداية</th><th>من</th><th>إلى</th><th>أعلى ارتفاع</th><th>المدة</th></tr>" + list.map(function (x) {
        return "<tr><td>" + dt(x.vis.start) + "</td><td>" + x.start_dir + "</td><td>" + x.end_dir + "</td><td>" + f(x.vis.max_elevation_deg, 0) + "°" + (x.vis.max_elevation_deg > 40 ? " (ساطعة جداً غالباً)" : "") + "</td><td>" + Math.max(1, Math.round((Date.parse(x.vis.end) - Date.parse(x.vis.start)) / 60000)) + " د</td></tr>";
      }).join("") + "</table>" : "<p class=\"sub-txt\">لا توجد مرورات مرئية خلال الأيام الخمسة القادمة من هذا الموقع (المرئي: فوق 10°، والمحطة مضاءة بالشمس، والسماء مظلمة).</p>") +
        "<p class=\"sub-txt\">العناصر المدارية عمرها " + f(age, 1) + " يوم" + (age > SatRadar.EPOCH_STALE_DAYS ? " — قديمة، والأوقات أقل دقة" : "") + (g.state === "stale" ? " (نسخة محفوظة لتعذّر التحديث)" : "") + ". الأوقات تقريبية بدقيقة.</p>";
      $("issIcs").disabled = !list.length; $("issAlert").disabled = !list.length;
    }).catch(function (e) { if (tok !== S.token) return; $("iss").innerHTML = "<p class=\"sub-txt\" style=\"color:#ffb4a8\">تعذّر تحميل العناصر المدارية: " + esc(e.message) + "</p>"; });
  }
  $("issIcs").onclick = function () {
    X.download("iss-passes.ics", SkyEvents.ics(S.passes.map(function (x) { return { start: x.vis.start, end: x.vis.end, kind: "iss", title_ar: "مرور محطة الفضاء الدولية", detail_ar: "من " + x.start_dir + " إلى " + x.end_dir + "، أعلى ارتفاع " + Math.round(x.vis.max_elevation_deg) + "° — " + S.place.name }; }), "مرور محطة الفضاء الدولية"), "text/calendar");
  };
  $("issAlert").onclick = function () {
    var next = S.passes.filter(function (x) { return Date.parse(x.vis.start) > Date.now(); })[0]; if (!next) return;
    var fire = function () {
      var ms = Date.parse(next.vis.start) - 5 * 60000 - Date.now(), msg = "محطة الفضاء الدولية بعد 5 دقائق: من " + next.start_dir + " إلى " + next.end_dir;
      setTimeout(function () { if (window.Notification && Notification.permission === "granted") new Notification("مرصد السعودية", { body: msg }); else window.alert(msg); }, Math.max(0, ms));
      $("issAlert").textContent = "سيصلك تنبيه الساعة " + t(new Date(Date.parse(next.vis.start) - 5 * 60000)) + " (أبقِ الصفحة مفتوحة)"; $("issAlert").disabled = true;
    };
    if (window.Notification && Notification.permission === "default") Notification.requestPermission().then(fire); else fire();
  };

  // ---------- 4) events ----------
  function renderEvents() {
    var from = new Date(), to = new Date(from.getTime() + 14 * 86400000), ev = SkyEvents.events(S.obs, from, to);
    $("events").innerHTML = ev.length ? "<table><tr><th>الموعد</th><th>الحدث</th></tr>" + ev.map(function (e) {
      var view = e.best_view ? "<br><span class=\"sub-txt\">أفضل رؤية: " + dt(e.best_view.time) + " جهة " + e.best_view.dir + "</span>" : "";
      return "<tr><td>" + dt(e.time) + "</td><td><b>" + esc(e.title_ar) + "</b>" + (e.detail_ar ? "<br><span class=\"sub-txt\">" + esc(e.detail_ar) + "</span>" : "") + view + "</td></tr>";
    }).join("") + "</table><div class=\"row no-print\" style=\"margin-top:8px\"><button type=\"button\" id=\"evIcs\">إضافة إلى التقويم</button></div>" : "<p class=\"sub-txt\">لا توجد أحداث بارزة خلال الأسبوعين القادمين.</p>";
    var b = $("evIcs"); if (b) b.onclick = function () { X.download("astronomy-events.ics", SkyEvents.ics(ev, "أحداث فلكية — " + S.place.name), "text/calendar"); };
  }

  // ---------- 7) darker places ----------
  $("darkBtn").onclick = function () {
    var c = { lat: S.place.lat, lon: S.place.lon }, tiles = DarkSites.tilesAround(c.lat, c.lon, 190), imgs = {}, done = 0, failed = 0;
    $("dark").innerHTML = "<p class=\"sub-txt\">جارٍ تحميل " + tiles.length + " صور من NASA وتحليلها…</p>";
    tiles.forEach(function (tl) {
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { try { var cv = document.createElement("canvas"); cv.width = 256; cv.height = 256; var x = cv.getContext("2d"); x.drawImage(im, 0, 0); imgs[tl.x + "/" + tl.y] = x.getImageData(0, 0, 256, 256).data; } catch (e) { failed++; } next(); };
      im.onerror = function () { failed++; next(); }; im.src = tl.url;
    });
    function next() {
      if (++done < tiles.length) return;
      if (failed === tiles.length) { $("dark").innerHTML = "<p class=\"sub-txt\" style=\"color:#ffb4a8\">تعذّر تحميل صور الأضواء الليلية من NASA الآن.</p>"; return; }
      var light = function (la, lo) { var p = DarkSites.tileOf(la, lo, DarkSites.ZOOM), k = Math.floor(p.x) + "/" + Math.floor(p.y), d = imgs[k]; if (!d) return null; var px = Math.floor((p.x % 1) * 256), py = Math.floor((p.y % 1) * 256), i = 4 * (py * 256 + px); return (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255; };
      var lights = DarkSites.lightGrid(c, 180, 3, light), r = DarkSites.rank(c, lights, { searchKm: 120 });
      $("dark").innerHTML = (failed ? "<p class=\"sub-txt\">تعذّر تحميل " + failed + " من الصور؛ النتائج أقل اكتمالاً.</p>" : "") + (r.places.length ? "<table><tr><th>المسافة والاتجاه</th><th>الضوء الاصطناعي مقارنة بموقعك</th><th></th></tr>" + r.places.map(function (p) {
        return "<tr><td>" + Math.round(p.km) + " كم نحو " + COMPASS(p.bearing) + "</td><td>" + (p.relative === null ? "—" : (p.relative < 0.01 ? "أقل من 1٪" : Math.round(p.relative * 100) + "٪")) + (p.dark_enough ? "" : " (أظلم المتاح)") + "</td><td><a style=\"color:#7cc4ff\" href=\"https://www.google.com/maps?q=" + p.lat.toFixed(2) + "," + p.lon.toFixed(2) + "\" rel=\"noopener\" target=\"_blank\">الخريطة</a></td></tr>";
      }).join("") + "</table>" : "<p class=\"sub-txt\">لم تُوجد أماكن.</p>");
    }
  };

  picker.choose();
})();
