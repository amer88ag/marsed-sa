// Magnetic declination from the World Magnetic Model (WMM2025 coefficients in vendor/wmm/2025).
// Declination D = angle from true north to magnetic north, positive east. A compass bearing
// becomes a true bearing with: true = magnetic + D.
// Algorithm: WMM technical report (NOAA/BGS) — geodetic→geocentric conversion on WGS-84,
// Schmidt semi-normalised associated Legendre functions, spherical-harmonic sum to n = 12.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MagneticDeclination = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const A_WGS = 6378.137, F_WGS = 1 / 298.257223563, E2 = F_WGS * (2 - F_WGS), R_REF = 6371.2;
  const D2R = Math.PI / 180;

  function decimalYear(date) {
    const y = date.getUTCFullYear(), start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
    return y + (date.getTime() - start) / (end - start);
  }

  // Returns {declination_deg, valid, model, valid_from, valid_to} or null for bad input.
  function compute(model, latDeg, lonDeg, altKm, date) {
    if (!model || !isFinite(latDeg) || !isFinite(lonDeg) || Math.abs(latDeg) > 90) return null;
    date = date || new Date();
    altKm = altKm || 0;
    const dt = decimalYear(date) - model.epoch;
    const valid = date >= new Date(model.start_date) && date <= new Date(model.end_date);
    const N = model.n_max;
    // Geodetic → geocentric spherical.
    const phi = latDeg * D2R, lam = lonDeg * D2R;
    const sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
    const Rc = A_WGS / Math.sqrt(1 - E2 * sinPhi * sinPhi);
    const p = (Rc + altKm) * cosPhi, z = (Rc * (1 - E2) + altKm) * sinPhi;
    const r = Math.sqrt(p * p + z * z);
    const phiC = Math.asin(z / r);
    const ct = Math.sin(phiC), st = Math.cos(phiC); // cos θ, sin θ (θ = geocentric colatitude)
    // Schmidt semi-normalised P[n][m](cos θ) and dP/dθ.
    const P = [], dP = [];
    for (let n = 0; n <= N; n++) { P.push(new Array(N + 1).fill(0)); dP.push(new Array(N + 1).fill(0)); }
    P[0][0] = 1; dP[0][0] = 0;
    for (let n = 1; n <= N; n++) {
      for (let m = 0; m <= n; m++) {
        if (n === m) {
          const k = n === 1 ? 1 : Math.sqrt(1 - 1 / (2 * n));
          P[n][n] = k * st * P[n - 1][n - 1];
          dP[n][n] = k * (st * dP[n - 1][n - 1] + ct * P[n - 1][n - 1]);
        } else {
          const k1 = Math.sqrt(n * n - m * m);
          const k2 = n >= 2 && n - 2 >= m ? Math.sqrt((n - 1) * (n - 1) - m * m) : 0;
          const pm2 = n - 2 >= m ? P[n - 2][m] : 0, dpm2 = n - 2 >= m ? dP[n - 2][m] : 0;
          P[n][m] = ((2 * n - 1) * ct * P[n - 1][m] - k2 * pm2) / k1;
          dP[n][m] = ((2 * n - 1) * (ct * dP[n - 1][m] - st * P[n - 1][m]) - k2 * dpm2) / k1;
        }
      }
    }
    let X = 0, Y = 0, Z = 0;
    for (let n = 1; n <= N; n++) {
      const rr = Math.pow(R_REF / r, n + 2);
      for (let m = 0; m <= n; m++) {
        const i = n * (n + 1) / 2 + m;
        const g = model.main_field_coeff_g[i] + dt * model.secular_var_coeff_g[i];
        const h = model.main_field_coeff_h[i] + dt * model.secular_var_coeff_h[i];
        const cm = Math.cos(m * lam), sm = Math.sin(m * lam);
        X += rr * (g * cm + h * sm) * dP[n][m];
        Y += st > 1e-10 ? rr * m * (g * sm - h * cm) * P[n][m] / st : 0;
        Z -= rr * (n + 1) * (g * cm + h * sm) * P[n][m];
      }
    }
    // Rotate geocentric field components to the geodetic frame (Y unchanged).
    const psi = phiC - phi;
    const Xg = X * Math.cos(psi) - Z * Math.sin(psi);
    const D = Math.atan2(Y, Xg) / D2R;
    return { declination_deg: D, valid: valid, model: model.name, valid_from: model.start_date, valid_to: model.end_date };
  }

  function toTrue(magneticBearing, declinationDeg) { return ((magneticBearing + declinationDeg) % 360 + 360) % 360; }

  return { compute, toTrue, decimalYear };
});
