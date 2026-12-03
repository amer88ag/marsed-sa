// Shared helpers for the astronomy pages: place selector (cities + opt-in GPS), time formatting, escaping.
// Privacy: GPS is requested only when the user picks «موقعي الحالي» (never restored automatically on reopen);
// coordinates come back rounded to 0.1° (≈ 11 km) from MyLocation and are not stored.
(function (root) {
  "use strict";
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function f(x, n) { return x === null || x === undefined || !isFinite(x) ? "—" : Number(x).toFixed(n === undefined ? 1 : n); }
  // All astronomy pages show Saudi time (Asia/Riyadh, UTC+3), whatever the phone's own time zone.
  const LOC = "ar-SA-u-nu-latn-ca-gregory", TZ = "Asia/Riyadh";
  function t(d) { return d ? new Date(d).toLocaleTimeString(LOC, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }) : "—"; }
  function dt(d) { return d ? new Date(d).toLocaleString(LOC, { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }) : "—"; }
  function day(d) { return d ? new Date(d).toLocaleDateString(LOC, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ }) : "—"; }
  // A location problem stays visible under later status messages until the user picks a place again.
  let notice = null;
  function status(msg, err) {
    const s = $("status"); if (!s) return;
    s.textContent = msg + (notice ? "\n⚠️ " + notice : "");
    s.style.whiteSpace = "pre-line";
    s.classList.toggle("error", !!err || !!notice);
  }

  // Fills <select id=selectId> and calls onPlace(place) now and on every change.
  function placePicker(selectId, storageKey, onPlace) {
    const sel = $(selectId), places = {};
    const o = document.createElement("option"); o.value = MyLocation.KEY; o.textContent = "📍 موقعي الحالي (GPS)"; sel.appendChild(o);
    [["منطقة عسير", CityRegistry.placesFor("asir")], ["مدن المملكة", CityRegistry.placesFor("dashboard")]].forEach(function (g) {
      const og = document.createElement("optgroup"); og.label = g[0];
      Object.keys(g[1]).forEach(function (k) { if (places[k]) return; places[k] = g[1][k]; const op = document.createElement("option"); op.value = k; op.textContent = g[1][k].name; og.appendChild(op); });
      sel.appendChild(og);
    });
    let saved = null; try { saved = localStorage.getItem(storageKey); } catch (e) {}
    const fallback = places.riyadh ? "riyadh" : Object.keys(places)[0];
    sel.value = saved && saved !== MyLocation.KEY && places[saved] ? saved : fallback;
    let last = sel.value;
    function choose() {
      const v = sel.value; notice = null; try { localStorage.setItem(storageKey, v); } catch (e) {}
      if (v === MyLocation.KEY) {
        status("جارٍ تحديد موقعك… قد يستغرق حتى 20 ثانية، وسيطلب المتصفح الإذن.");
        return MyLocation.request().then(function (p) { p.name = MyLocation.label(p, places) + (p.gps_accuracy_m ? " · دقة الجهاز ±" + (p.gps_accuracy_m >= 1000 ? (p.gps_accuracy_m / 1000).toFixed(1) + " كم" : p.gps_accuracy_m + " م") : ""); onPlace(p); })
          .catch(function (err) {
            // Go back to the city the user had (not always Riyadh) and keep the reason visible.
            const back = last && last !== MyLocation.KEY && places[last] ? last : fallback;
            sel.value = back; try { localStorage.setItem(storageKey, back); } catch (e) {}
            notice = err.message + " (عُرضت " + places[back].name + " بدلاً منه.)";
            onPlace(Object.assign({ key: back }, places[back])); status($("status") ? $("status").textContent.split("\n⚠️")[0] : "", true);
          });
      }
      last = v; onPlace(Object.assign({ key: v }, places[v])); return Promise.resolve();
    }
    sel.addEventListener("change", choose);
    return { choose: choose, places: places };
  }

  function download(name, text, type) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  root.Astro = { $: $, esc: esc, f: f, t: t, dt: dt, day: day, status: status, placePicker: placePicker, download: download };
})(typeof globalThis !== "undefined" ? globalThis : this);
