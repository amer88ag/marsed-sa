// Navigation satellites above the observer, COMPUTED from CelesTrak GNSS orbital elements (SGP4).
// A web page cannot read the satellites a phone actually receives or their signal strength (browsers
// expose only the position and its accuracy), so this is the theoretical sky, not the receiver's view.
// DOP (dilution of precision) is computed from the geometry of satellites above an elevation mask.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GnssSky = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const R = Math.PI / 180;
  const SYSTEMS = Object.freeze({
    gps: { ar: "GPS (أمريكي)", color: "#5fa8ff" },
    galileo: { ar: "Galileo (أوروبي)", color: "#5fe39a" },
    glonass: { ar: "GLONASS (روسي)", color: "#ff8a8a" },
    beidou: { ar: "BeiDou (صيني)", color: "#ffcf5a" },
    other: { ar: "أنظمة أخرى", color: "#c9b3ff" }
  });
  // CelesTrak object names, e.g. "GPS BIIF-1  (PRN 25)", "GSAT0101 (GALILEO-PRN E11)", "COSMOS 2433 (720)", "BEIDOU-3 M1 (C19)".
  function classify(name) {
    const n = String(name || "").toUpperCase();
    let m;
    if (/^GPS|NAVSTAR/.test(n)) { m = n.match(/PRN\s*(\d+)/); return { system: "gps", prn: m ? "G" + m[1].padStart(2, "0") : null }; }
    if (/GALILEO|^GSAT/.test(n)) { m = n.match(/PRN\s*(E\d+)/) || n.match(/\((E\d+)\)/); return { system: "galileo", prn: m ? m[1] : null }; }
    if (/BEIDOU|COMPASS/.test(n)) { m = n.match(/\((C\d+)\)/); return { system: "beidou", prn: m ? m[1] : null }; }
    if (/COSMOS|GLONASS/.test(n)) return { system: "glonass", prn: null }; // "(720)" is the GLONASS number, not a slot/PRN
    if (/QZS|IRNSS|NAVIC/.test(n)) return { system: "other", prn: null };
    return { system: "other", prn: null };
  }

  // Solve (GᵀG)⁻¹ by Gauss-Jordan; null if singular.
  function invert(M) {
    const n = M.length, A = M.map(function (r, i) { return r.concat(Array.from({ length: n }, function (_, j) { return i === j ? 1 : 0; })); });
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      const t = A[c]; A[c] = A[p]; A[p] = t;
      const d = A[c][c]; for (let k = 0; k < 2 * n; k++) A[c][k] /= d;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; if (f) for (let k = 0; k < 2 * n; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map(function (r) { return r.slice(n); });
  }
  // DOP from {az, el, system} above `mask` degrees. One receiver-clock unknown per system used
  // (how multi-constellation receivers solve), so mixing systems is not over-credited.
  function dop(sats, mask) {
    const use = sats.filter(function (s) { return s.el >= (mask === undefined ? 10 : mask); });
    const systems = Array.from(new Set(use.map(function (s) { return s.system; })));
    const k = 3 + systems.length;
    if (use.length < k) return { n: use.length, pdop: null, hdop: null, vdop: null, gdop: null, systems: systems.length };
    const G = use.map(function (s) {
      const ce = Math.cos(s.el * R);
      const row = [-ce * Math.sin(s.az * R), -ce * Math.cos(s.az * R), -Math.sin(s.el * R)];
      systems.forEach(function (sys) { row.push(sys === s.system ? 1 : 0); });
      return row;
    });
    const N = Array.from({ length: k }, function (_, i) { return Array.from({ length: k }, function (_, j) { return G.reduce(function (a, r) { return a + r[i] * r[j]; }, 0); }); });
    const Q = invert(N); if (!Q) return { n: use.length, pdop: null, hdop: null, vdop: null, gdop: null, systems: systems.length };
    const tr = Q.reduce(function (a, r, i) { return a + r[i]; }, 0);
    return { n: use.length, systems: systems.length, hdop: Math.sqrt(Q[0][0] + Q[1][1]), vdop: Math.sqrt(Q[2][2]), pdop: Math.sqrt(Q[0][0] + Q[1][1] + Q[2][2]), gdop: Math.sqrt(tr) };
  }
  function dopLabel(d) {
    if (d === null || d === undefined) return { id: "unknown", ar: "غير كافٍ للحساب" };
    if (d < 1.5) return { id: "excellent", ar: "ممتاز" };
    if (d < 2.5) return { id: "good", ar: "جيد جداً" };
    if (d < 5) return { id: "fair", ar: "متوسط" };
    return { id: "poor", ar: "ضعيف" };
  }
  // Group counts per system.
  function counts(sats, mask) {
    const out = {}; Object.keys(SYSTEMS).forEach(function (k) { out[k] = 0; });
    sats.forEach(function (s) { if (s.el >= (mask || 0)) out[s.system]++; });
    return out;
  }
  return { SYSTEMS, classify, dop, dopLabel, counts, invert };
});
