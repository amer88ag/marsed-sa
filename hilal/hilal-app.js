// «الهلال»: crescent visibility evenings and a Saudi map (Odeh criterion).
(function () {
  "use strict";
  var X = Astro, $ = X.$, esc = X.esc, f = X.f, t = X.t, A = Astronomy;
  var S = { place: null, res: null };
  // Approximate outline of Saudi Arabia (lon, lat), simplified for orientation only.
  var KSA = [[34.6,28.1],[35.4,28.0],[36.0,29.2],[37.0,31.5],[38.0,32.0],[39.2,32.2],[40.4,31.9],[42.1,31.1],[44.7,29.2],[46.5,29.1],[47.4,29.0],[48.4,28.5],[48.8,27.7],[49.6,26.9],[50.2,26.2],[50.6,25.0],[51.3,24.3],[52.0,23.0],[55.6,22.0],[55.2,20.0],[52.0,19.0],[49.1,18.6],[48.2,18.2],[47.0,17.0],[46.4,17.2],[44.6,17.4],[43.3,17.0],[43.0,16.6],[42.8,16.4],[42.0,17.6],[41.2,18.9],[40.6,19.8],[39.6,21.1],[39.0,22.3],[38.4,23.8],[37.6,24.6],[36.6,25.8],[35.7,27.1],[34.6,28.1]];
  var BOX = { south: 16, north: 32, west: 34, east: 56 };
  var COLORS = { A: "#2f9e5b", B: "#c9a227", C: "#c45f2a", D: "#5b2a3a" };

  var picker = X.placePicker("place", "marsed.hilal.place", function (p) { S.place = p; run(); });
  $("which").onchange = run;

  function run() {
    var k = Number($("which").value), from = new Date();
    // Most recent past conjunction: search BACKWARD from now (a forward search from now−32 d can land a month too early).
    if (k === -1) from = new Date(A.SearchMoonPhase(0, A.MakeTime(new Date()), -32).date.getTime() - 86400000);
    if (k === 1) from = new Date(A.SearchMoonPhase(0, A.MakeTime(new Date()), 32).date.getTime() + 2 * 86400000);
    var obs = new A.Observer(S.place.lat, S.place.lon, 0), r = S.res = Crescent.aroundNewMoon(obs, from);
    $("sumCard").hidden = false;
    $("sumTitle").textContent = "الاقتران (المحاق): " + X.dt(r.conjunction) + " — " + S.place.name;
    $("evenings").innerHTML = "<table><tr><th>المساء</th><th>عند الغروب</th><th>عودة</th><th>يالوب</th></tr>" + r.evenings.map(function (e) {
      if (e.reason === "not_new_moon_period") return "<tr><td>" + X.day(e.sunset) + "</td><td colspan=\"3\" class=\"sub-txt\">قبل الاقتران: لا هلال جديد</td></tr>";
      var head = "<td>" + X.day(e.sunset) + "</td><td class=\"sub-txt\">الغروب " + t(e.sunset) + " · القمر " + (e.moonset ? "يغرب " + t(e.moonset) : "—") + "<br>المكث " + (e.lag_min === null ? "—" : Math.round(e.lag_min) + " د") + " · العمر " + f(e.age_hours, 1) + " س" + (e.ok && e.arcl_topo ? " · الاستطالة " + f(e.arcl_topo, 1) + "°" : "") + "</td>";
      if (e.verdict === "sets_before_sun") return "<tr>" + head + "<td colspan=\"2\"><span class=\"badge lvl-D\">" + esc(e.ar) + "</span></td></tr>";
      return "<tr>" + head + "<td><span class=\"badge lvl-" + e.odeh.zone + "\">" + e.odeh.zone + "</span> " + esc(e.odeh.ar) + "<br><span class=\"sub-txt\">V = " + f(e.odeh.V, 2) + "</span></td><td><span class=\"badge lvl-" + e.yallop.cls + "\">" + e.yallop.cls + "</span> " + esc(e.yallop.ar) + "<br><span class=\"sub-txt\">q = " + f(e.yallop.q, 3) + "</span>" + (e.danjon ? "<br><span class=\"sub-txt\">" + esc(e.danjon) + "</span>" : "") + "</td></tr>";
    }).join("") + "</table><p class=\"sub-txt\">أفضل وقت للتحري في كل مساء: بعد الغروب بنحو 4/9 مدة المكث، جهة الغرب قرب موضع غروب الشمس. ابحث بمنظار ثنائي أولاً.</p>";
    var sel = $("mapEve"); sel.innerHTML = "";
    r.evenings.forEach(function (e, i) { if (e.reason === "not_new_moon_period") return; var o = document.createElement("option"); o.value = i; o.textContent = X.day(e.sunset); sel.appendChild(o); });
    var firstUseful = r.evenings.findIndex(function (e) { return e.ok && e.odeh && e.odeh.zone !== "D"; });
    if (firstUseful >= 0) sel.value = firstUseful;
    sel.onchange = drawMap;
    $("mapCard").hidden = !sel.options.length;
    X.status("الحساب لـ " + S.place.name + " · تقدير فلكي");
    setTimeout(drawMap, 30);
  }

  function drawMap() {
    var e = S.res.evenings[Number($("mapEve").value)]; if (!e) return;
    $("mapDay").textContent = "— مساء " + X.day(e.sunset);
    var c = $("map"), x = c.getContext("2d"), W = c.width, H = c.height;
    var px = function (lon, lat) { return [(lon - BOX.west) / (BOX.east - BOX.west) * W, (BOX.north - lat) / (BOX.north - BOX.south) * H]; };
    x.fillStyle = "#0b1426"; x.fillRect(0, 0, W, H);
    var day = new Date(e.sunset), g = Crescent.grid(day, BOX, 1, {}), cw = W / (BOX.east - BOX.west), ch = H / (BOX.north - BOX.south);
    // Clip to the outline, then paint cells.
    x.save(); x.beginPath(); KSA.forEach(function (p, i) { var q = px(p[0], p[1]); if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }); x.closePath(); x.clip();
    g.forEach(function (cell) { var q = px(cell.lon - 0.5, cell.lat + 0.5); x.fillStyle = cell.verdict === "sets_before_sun" ? "#333" : COLORS[cell.odeh] || "#222"; x.fillRect(q[0], q[1], cw + 1, ch + 1); });
    x.restore();
    x.strokeStyle = "rgba(255,255,255,.7)"; x.lineWidth = 1.5; x.beginPath(); KSA.forEach(function (p, i) { var q = px(p[0], p[1]); if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }); x.stroke();
    // Cities.
    Object.keys(picker.places).forEach(function (k) { var pl = picker.places[k]; if (pl.lat < BOX.south || pl.lat > BOX.north || pl.lon < BOX.west || pl.lon > BOX.east) return; var q = px(pl.lon, pl.lat); x.fillStyle = "#fff"; x.beginPath(); x.arc(q[0], q[1], 2.5, 0, 7); x.fill(); if (["riyadh", "makkah", "jeddah", "dammam", "abha", "tabuk", "madinah", "hail"].indexOf(k) >= 0) { x.font = "12px sans-serif"; x.textAlign = "center"; x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,.7)"; x.strokeText(pl.name, q[0], q[1] - 6); x.fillText(pl.name, q[0], q[1] - 6); } });
  }

  picker.choose();
})();
