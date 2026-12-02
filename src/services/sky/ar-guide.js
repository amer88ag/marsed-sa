// Step-by-step guidance in the sky camera: one clear instruction at a time.
// Steps: sensors → compass quality → choose a target → aim (turn, then tilt) → hold → confirm with the image.
// Pure logic; the page feeds it the current state and draws the result.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ArGuide = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const R = Math.PI / 180;
  function sep(a1, z1, a2, z2) {
    const c = Math.sin(a1 * R) * Math.sin(a2 * R) + Math.cos(a1 * R) * Math.cos(a2 * R) * Math.cos((z1 - z2) * R);
    return Math.acos(Math.max(-1, Math.min(1, c))) / R;
  }
  const TURN_TOL = 4, TILT_TOL = 4;

  // Aim instruction from the camera direction (pose) to the target. Turn first, then tilt — one action at a time.
  // Near the zenith the azimuth is meaningless, so tilt comes first there.
  function aim(pose, target, lockDeg) {
    const dAz = ((target.az - pose.az + 540) % 360) - 180, dAlt = target.alt - pose.alt, off = sep(pose.alt, pose.az, target.alt, target.az);
    const lock = off <= (lockDeg || 3);
    if (lock) return { action: "hold", ar: "ثبّت الجوال — الهدف داخل الدائرة", off: off, d_az: dAz, d_alt: dAlt };
    const highFirst = target.alt > 70 || pose.alt > 70;
    const turn = Math.abs(dAz) * Math.cos(Math.min(80, Math.max(Math.abs(pose.alt), Math.abs(target.alt))) * R) > TURN_TOL;
    const tilt = Math.abs(dAlt) > TILT_TOL;
    if (turn && !(highFirst && tilt)) {
      const n = Math.round(Math.abs(dAz));
      return { action: dAz > 0 ? "right" : "left", ar: (dAz > 0 ? "استدر يميناً " : "استدر يساراً ") + n + "°" + (n > 120 ? " (الهدف خلفك تقريباً)" : ""), off: off, d_az: dAz, d_alt: dAlt };
    }
    if (tilt) return { action: dAlt > 0 ? "up" : "down", ar: (dAlt > 0 ? "ارفع الجوال " : "اخفض الجوال ") + Math.round(Math.abs(dAlt)) + "°", off: off, d_az: dAz, d_alt: dAlt };
    // Small residuals in both: nudge towards whichever is larger.
    return Math.abs(dAz) >= Math.abs(dAlt)
      ? { action: dAz > 0 ? "right" : "left", ar: dAz > 0 ? "قليلاً إلى اليمين" : "قليلاً إلى اليسار", off: off, d_az: dAz, d_alt: dAlt }
      : { action: dAlt > 0 ? "up" : "down", ar: dAlt > 0 ? "ارفع قليلاً" : "اخفض قليلاً", off: off, d_az: dAz, d_alt: dAlt };
  }

  // st: { motion: true|false|null, hasCompass, spreadDeg, calibrated, target: {alt, az, name} | null,
  //       pose: {alt, az}, holdMs, matched (recent plate solve), cameraOk, lockDeg }
  // Returns { step (1–6), of: 6, title, ar, action, done: [bool…] }
  function next(st) {
    const done = [false, false, false, false, false, false];
    if (st.motion !== true) return { step: 1, of: 6, title: "تشغيل الحساسات", ar: st.motion === false ? "لم يُسمح بحساسات الحركة. فعّلها من إعدادات المتصفح ثم أعد المحاولة." : "اضغط «تشغيل الكاميرا والحساسات» واسمح بالوصول.", action: "none", done: done };
    done[0] = true;
    if (!st.hasCompass && !st.calibrated) return { step: 2, of: 6, title: "البوصلة", ar: "جهازك لا يعطي اتجاه الشمال. عايِر على نجم لامع («معايرة على نجم») أو اضغط «مطابقة صورة النجوم».", action: "calibrate", done: done };
    if (st.spreadDeg !== null && st.spreadDeg > 6) return { step: 2, of: 6, title: "البوصلة", ar: "القراءات متذبذبة: حرّك الجوال في الهواء على شكل الرقم 8 ثم ثبّته، وابتعد عن السيارات والحديد.", action: "figure8", done: done };
    done[1] = true;
    if (!st.target) return { step: 3, of: 6, title: "اختر هدفاً", ar: "اختر نجماً أو كوكباً من القائمة أدناه، أو ابحث عنه بالاسم.", action: "choose", done: done };
    done[2] = true;
    if (st.target.alt <= 0) return { step: 3, of: 6, title: "اختر هدفاً", ar: st.target.name + " تحت الأفق الآن. اختر هدفاً آخر.", action: "choose", done: done };
    const a = aim(st.pose, st.target, st.lockDeg);
    if (a.action !== "hold") return Object.assign({ step: 4, of: 6, title: "وجّه الجوال إلى " + st.target.name, done: done }, a);
    done[3] = true;
    if ((st.holdMs || 0) < 1000) return Object.assign({ step: 5, of: 6, title: "ثبّت", done: done }, a);
    done[4] = true;
    if (!st.matched) return Object.assign({ step: 6, of: 6, title: "تأكيد", done: done }, a, { action: "confirm", ar: st.cameraOk ? "الهدف أمامك حسب البوصلة. اضغط «تأكيد بالصورة» ليُطابَق مع النجوم الحقيقية." : "الهدف أمامك حسب البوصلة (لا توجد كاميرا للتأكيد بالصورة)." });
    done[5] = true;
    return Object.assign({ step: 6, of: 6, title: "تم", done: done }, a, { action: "done", ar: "تم ✓ — " + st.target.name + " في وسط الدائرة، وأُكِّد بمطابقة الصورة." });
  }

  // Bright, easy targets above the horizon for the "choose" step.
  function suggestions(list, max) {
    return list.filter(function (o) { return o.alt > 10 && o.mag !== null && o.mag <= 2; })
      .sort(function (a, b) { return a.mag - b.mag; }).slice(0, max || 6);
  }
  // Small compass dial (SVG text): turns with the heading; a yellow dot marks the target azimuth.
  function compassSvg(heading, targetAz) {
    let g = '<svg viewBox="-32 -32 64 64" aria-hidden="true"><circle r="30" fill="#0b1426" stroke="#2a3b5e"/><g transform="rotate(' + (-heading).toFixed(1) + ')">';
    [[0, "ش", "#ff4d6d"], [90, "ق", "#cfe0ff"], [180, "ج", "#cfe0ff"], [270, "غ", "#cfe0ff"]].forEach(function (c) { const r = c[0] * R; g += '<text x="' + (Math.sin(r) * 21).toFixed(1) + '" y="' + (-Math.cos(r) * 21 + 4).toFixed(1) + '" font-size="10" font-weight="700" fill="' + c[2] + '" text-anchor="middle">' + c[1] + "</text>"; });
    if (targetAz !== null && targetAz !== undefined) { const rt = targetAz * R; g += '<circle cx="' + (Math.sin(rt) * 27).toFixed(1) + '" cy="' + (-Math.cos(rt) * 27).toFixed(1) + '" r="4" fill="#ffe9a8"/>'; }
    return g + '</g><polygon points="0,-31 -4,-24 4,-24" fill="#e8eefc"/><text y="4" font-size="11" fill="#e8eefc" text-anchor="middle">' + Math.round(heading) + "°</text></svg>";
  }
  return { aim, next, suggestions, sep, compassSvg };
});
