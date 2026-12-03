// «التقويم الفلكي»: a year of events for the chosen place, grouped by month; printable; ICS export.
(function () {
  "use strict";
  var X = Astro, $ = X.$, esc = X.esc;
  var KINDS = [["moon_phase", "أطوار القمر"], ["perigee", "الحضيض والأوج"], ["eclipse", "الكسوف والخسوف"], ["meteor", "زخات الشهب"], ["conjunction", "الاقترانات"], ["opposition", "التقابل والاستطالة"], ["season", "الفصول"]];
  var GROUP = { apogee: "perigee", supermoon: "perigee", lunar_eclipse: "eclipse", solar_eclipse: "eclipse", elongation: "opposition" };
  var MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  var S = { place: null, list: [] }, now = new Date();
  var on = {}; KINDS.forEach(function (k) { on[k[0]] = k[0] !== "moon_phase"; });
  $("kinds").innerHTML = KINDS.map(function (k) { return "<label style=\"flex-direction:row;align-items:center;gap:4px\"><input type=\"checkbox\" data-k=\"" + k[0] + "\"" + (on[k[0]] ? " checked" : "") + ">" + k[1] + "</label>"; }).join("");
  $("kinds").onchange = function (e) { on[e.target.dataset.k] = e.target.checked; render(); };
  var y0 = now.getUTCFullYear(); [y0, y0 + 1].forEach(function (y) { var o = document.createElement("option"); o.value = y; o.textContent = y; $("year").appendChild(o); });
  $("year").onchange = run;
  var picker = X.placePicker("place", "marsed.calendar.place", function (p) { S.place = p; run(); });

  function group(e) { return GROUP[e.kind] || e.kind; }
  function run() {
    var y = Number($("year").value), obs = SkyEngine.observer(S.place.lat, S.place.lon, 0);
    X.status("جارٍ حساب أحداث " + y + "…");
    setTimeout(function () {
      // Saudi local year boundaries (UTC+3).
      S.list = SkyEvents.events(obs, new Date(Date.UTC(y, 0, 1, -3)), new Date(Date.UTC(y + 1, 0, 1, -3)), { conjunctions: true });
      $("h1").textContent = "التقويم الفلكي " + y + " — " + S.place.name;
      render(); X.status("محسوب لـ " + S.place.name + " · " + S.list.length + " حدثاً");
    }, 20);
  }
  function shown() { return S.list.filter(function (e) { return on[group(e)]; }); }
  function render() {
    var by = {}; shown().forEach(function (e) { var m = new Date(Date.parse(e.time) + 3 * 3600000).getUTCMonth(); (by[m] = by[m] || []).push(e); });
    $("months").innerHTML = MONTHS.map(function (name, m) {
      var ev = by[m] || []; if (!ev.length) return "";
      return "<section class=\"card month\"><h2>" + name + "</h2><table>" + ev.map(function (e) {
        return "<tr" + (e.visible === false ? " class=\"dim\"" : "") + "><td style=\"white-space:nowrap\">" + X.dt(e.time) + "</td><td><b>" + esc(e.title_ar) + "</b>" + (e.detail_ar ? "<br><span class=\"sub-txt\">" + esc(e.detail_ar) + "</span>" : "") + (e.visible === false ? "<br><span class=\"sub-txt\">غير مرئي من موقعك</span>" : "") + "</td></tr>";
      }).join("") + "</table></section>";
    }).join("") || "<p class=\"sub-txt\">لا توجد أحداث في الأنواع المختارة.</p>";
  }
  $("print").onclick = function () { window.print(); };
  $("ics").onclick = function () { X.download("astronomy-" + $("year").value + ".ics", SkyEvents.ics(shown(), "التقويم الفلكي " + $("year").value + " — " + S.place.name), "text/calendar"); };
  picker.choose();
})();
