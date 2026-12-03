// Camera-view geometry for the sky guide: project sky directions to screen pixels for a phone pose,
// and turn a star-match transform back into a corrected pose (heading, tilt, roll, field of view).
// Screen: x to the right, y downwards, origin top-left. Pose: {alt, az, roll} in degrees.
(function (root, factory) {
  const api = factory(root && root.SkyEngine ? root.SkyEngine : (typeof require === "function" ? require("./sky-engine.js") : null),
    root && root.StarMatch ? root.StarMatch : (typeof require === "function" ? require("./star-match.js") : null));
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ArView = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (E, SM) {
  "use strict";
  const D2R = Math.PI / 180;

  function focal(W, fovDeg) { return (W / 2) / Math.tan(fovDeg / 2 * D2R); }

  function project(alt, az, W, H, pose, fovDeg) {
    const p = E.gnomonic(alt, az, pose.alt, pose.az); if (!p) return null;
    const f = focal(W, fovDeg), r = pose.roll * D2R, c = Math.cos(r), s = Math.sin(r);
    const x = p.x * c - p.y * s, y = p.x * s + p.y * c;
    return { x: W / 2 + f * x, y: H / 2 - f * y };
  }

  function unproject(sx, sy, W, H, pose, fovDeg) {
    const f = focal(W, fovDeg), r = pose.roll * D2R, c = Math.cos(r), s = Math.sin(r);
    const X = (sx - W / 2) / f, Y = -(sy - H / 2) / f;
    return E.gnomonicInverse(X * c + Y * s, -X * s + Y * c, pose.alt, pose.az);
  }

  // T maps predicted pixels (made with `pose`, `fovDeg`) onto detected pixels. Returns the corrected pose
  // and field of view, and the deltas to store as calibration.
  function correct(T, pose, W, H, fovDeg) {
    const c = SM.invert(T, { x: W / 2, y: H / 2 });
    const truth = unproject(c.x, c.y, W, H, pose, fovDeg);
    const fov = 2 * Math.atan(Math.tan(fovDeg / 2 * D2R) / T.scale) / D2R;
    const d_az = ((truth.az - pose.az + 540) % 360) - 180, d_alt = truth.alt - pose.alt, d_roll = -T.rotation_deg;
    return { pose: { alt: truth.alt, az: ((truth.az % 360) + 360) % 360, roll: pose.roll + d_roll }, fov: fov, d_az: d_az, d_alt: d_alt, d_roll: d_roll };
  }

  return { project, unproject, correct, focal };
});
