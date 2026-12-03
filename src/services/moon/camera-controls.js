// Camera controls from MediaStreamTrack.getCapabilities(): which of zoom / focus / exposure the
// browser and device actually expose, with their ranges. Browsers differ a lot (Safari exposes few
// of them); unsupported controls are reported as such instead of being shown as working.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CameraControls = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function range(c) { return c && typeof c === "object" && isFinite(c.min) && isFinite(c.max) && c.max > c.min ? { min: c.min, max: c.max, step: c.step || (c.max - c.min) / 100 } : null; }

  function describe(caps, settings) {
    caps = caps || {}; settings = settings || {};
    const out = [];
    const zoom = range(caps.zoom);
    out.push({ id: "zoom", ar: "التقريب", supported: !!zoom, range: zoom, value: settings.zoom });
    const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
    const fd = range(caps.focusDistance);
    out.push({ id: "focus", ar: "التركيز", supported: focusModes.length > 0 || !!fd, modes: focusModes, range: fd, manual: focusModes.indexOf("manual") >= 0 && !!fd, value: settings.focusDistance, mode: settings.focusMode });
    const expModes = Array.isArray(caps.exposureMode) ? caps.exposureMode : [];
    const ec = range(caps.exposureCompensation), et = range(caps.exposureTime), iso = range(caps.iso);
    out.push({ id: "exposure", ar: "التعريض", supported: !!ec || !!et, modes: expModes, compensation: ec, time: et, iso: iso, value: settings.exposureCompensation });
    return out;
  }

  // Constraint objects for applyConstraints({advanced: [...]}).
  function constraint(id, value, extra) {
    if (id === "zoom") return { zoom: value };
    if (id === "focus") return value === "continuous" ? { focusMode: "continuous" } : { focusMode: "manual", focusDistance: value };
    if (id === "exposure") return extra === "time" ? { exposureMode: "manual", exposureTime: value } : { exposureCompensation: value };
    return null;
  }

  // Video inputs; labels are empty until camera permission is granted.
  function lenses(devices) {
    return (devices || []).filter(function (d) { return d.kind === "videoinput"; }).map(function (d, i) {
      const l = d.label || "";
      const facing = /back|rear|environment|خلف/i.test(l) ? "back" : /front|user|أمام/i.test(l) ? "front" : "unknown";
      const kind = /ultra|wide.*0\.5|0\.5x/i.test(l) ? "ultrawide" : /tele|zoom|[2-9]x/i.test(l) ? "tele" : "main";
      return { deviceId: d.deviceId, label: l || ("كاميرا " + (i + 1)), facing: facing, kind: kind };
    });
  }

  return { describe, constraint, lenses };
});
