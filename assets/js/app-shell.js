// Shared bottom dock for the observatory's section pages (app style).
// Pages live one directory below the site root, so links are "../<slug>/".
(function () {
  "use strict";
  var ITEMS = [
    { slug: "app", label: "الطقس الآن", icon: "☀", ring: "#7cc4ff" },
    { slug: "layers", label: "الخريطة", icon: "🗺", ring: "#6fc3d3" },
    { slug: "models", label: "النماذج", icon: "≣", ring: "#8fb6ff" },
    { slug: "air", label: "الهواء", icon: "≋", ring: "#6fd3a8" },
    { slug: "events", label: "الأحداث", icon: "⚠", ring: "#f0a35b" },
    { slug: "elevation", label: "التضاريس", icon: "⛰", ring: "#9bd36f" },
    { slug: "seasons", label: "المواسم", icon: "🌱", ring: "#c9d36f" },
    { slug: "satellite", label: "الأقمار الصناعية", icon: "🛰", ring: "#b27cf0" },
    { slug: "earth-memory", label: "ذاكرة الأرض", icon: "🌍", ring: "#7cb8f0" },
    { slug: "flights", label: "الطيران", icon: "✈", ring: "#8a8cf0" },
    { slug: "sat-radar", label: "رادار الأقمار", icon: "◎", ring: "#d07cf0" },
    { slug: "", label: "اللوحة الكاملة", icon: "▦", ring: "#a9b8d6", href: "../index.html" }
  ];
  function current() {
    var parts = location.pathname.split("/").filter(Boolean);
    var last = parts[parts.length - 1] || "";
    return /\.html?$/.test(last) ? (parts[parts.length - 2] || "") : last;
  }
  function build() {
    if (document.querySelector(".app-dock")) return;
    var here = current();
    var style = document.createElement("style");
    style.textContent =
      ".app-dock{position:fixed;inset-inline:0;bottom:0;z-index:1200;background:rgba(10,20,45,.94);border-top:1px solid rgba(255,255,255,.12);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);padding:8px 4px calc(8px + env(safe-area-inset-bottom))}" +
      ".app-dock nav{max-width:760px;margin:auto;display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;scroll-snap-type:x proximity}.app-dock nav::-webkit-scrollbar{display:none}" +
      ".app-dock a{flex:0 0 68px;scroll-snap-align:center;text-align:center;color:#eef3fb!important;text-decoration:none;font-size:11px;line-height:1.3;opacity:.82;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Tahoma,Arial,sans-serif}" +
      ".app-dock a span{display:grid;place-items:center;width:44px;height:44px;margin:0 auto 4px;border-radius:50%;border:2px solid var(--ring);font-size:19px;color:#fff}" +
      ".app-dock a[aria-current=page]{opacity:1;font-weight:700}.app-dock a[aria-current=page] span{background:var(--ring);color:#0b1a3d;box-shadow:0 0 0 4px rgba(255,255,255,.08)}" +
      "@media(min-width:900px){.app-dock nav{justify-content:center}}";
    document.head.appendChild(style);
    var dock = document.createElement("div");
    dock.className = "app-dock";
    var nav = document.createElement("nav");
    nav.setAttribute("aria-label", "أقسام المرصد");
    ITEMS.forEach(function (it) {
      var a = document.createElement("a");
      a.href = it.href || ("../" + it.slug + "/");
      a.style.setProperty("--ring", it.ring);
      var s = document.createElement("span");
      s.setAttribute("aria-hidden", "true");
      s.textContent = it.icon;
      a.appendChild(s);
      a.appendChild(document.createTextNode(it.label));
      if (it.slug && it.slug === here) a.setAttribute("aria-current", "page");
      nav.appendChild(a);
    });
    dock.appendChild(nav);
    document.body.appendChild(dock);
    var active = nav.querySelector("[aria-current=page]");
    if (active && active.scrollIntoView) { try { active.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {} }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
