// Starting the phone camera reliably (sky guide and moon camera), especially on iPhone Safari:
// - only ever called from a user tap (callers wire it to a button);
// - video gets playsinline + muted before srcObject, then play() is called explicitly (autoplay alone
//   can leave Safari showing a black frame with its loading spinner);
// - resolves only when frames actually arrive ("playing" / videoWidth > 0), with a timeout;
// - every failure is classified into a clear Arabic message and the tracks are stopped;
// - the caller is told when a running stream ends (app sent to background, camera taken by another app).
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CameraStream = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const RETRY = " ثم اضغط «إعادة المحاولة».", PRESS = " اضغط «إعادة المحاولة».";
  const MESSAGES = {
    insecure: "الكاميرا تحتاج اتصالاً آمناً (https).",
    unsupported: "المتصفح لا يدعم تشغيل الكاميرا هنا.",
    denied: "لم يُسمح بالوصول إلى الكاميرا. في الآيفون: الإعدادات ← Safari ← الكاميرا ← «سماح»، أو اضغط «ᴀA» في شريط العنوان ← إعدادات موقع الويب ← الكاميرا،" + RETRY,
    not_found: "لم تُوجد كاميرا في هذا الجهاز.",
    busy: "تعذّر فتح الكاميرا؛ قد تكون مستخدمة في تطبيق آخر. أغلقه" + RETRY,
    play_blocked: "منع المتصفح تشغيل صورة الكاميرا تلقائياً.",
    no_frames: "اتصلت الصفحة بالكاميرا لكن لم تصل صورة.",
    ended: "توقف بث الكاميرا (ربما انتقلت إلى تطبيق آخر أو أوقفه النظام).",
    unknown: "تعذّر تشغيل الكاميرا."
  };
  function classify(err) {
    const name = err && (err.code || err.name);
    let code = "unknown";
    if (name === "insecure" || name === "SecurityError") code = name === "SecurityError" ? "denied" : "insecure";
    else if (name === "unsupported" || name === "TypeError") code = "unsupported";
    else if (name === "NotAllowedError" || name === "PermissionDeniedError") code = "denied";
    else if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") code = "not_found";
    else if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") code = "busy";
    else if (name === "play_blocked" || name === "no_frames" || name === "ended") code = name;
    const retry = code !== "insecure" && code !== "unsupported" && code !== "not_found";
    let ar = MESSAGES[code];
    if (code === "no_frames" || code === "ended" || code === "unknown" || code === "play_blocked") ar += PRESS;
    if (code === "unknown" && err && err.message) ar = MESSAGES.unknown + " (" + String(err.message).slice(0, 80) + ")" + PRESS;
    return { code: code, ar: ar, retry: retry };
  }
  function stop(stream) { if (stream && stream.getTracks) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); }

  // opts: { constraints, fallback (constraints tried once if the first ones are not satisfiable),
  //         timeoutMs (default 8000), env: { navigator, isSecureContext } for tests }
  function start(video, opts) {
    opts = opts || {};
    const env = opts.env || { navigator: typeof navigator !== "undefined" ? navigator : null, isSecureContext: typeof isSecureContext === "undefined" ? true : isSecureContext };
    const nav = env.navigator, timeoutMs = opts.timeoutMs || 8000;
    if (env.isSecureContext === false) return Promise.reject(classify({ code: "insecure" }));
    if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function") return Promise.reject(classify({ code: "unsupported" }));
    const constraints = opts.constraints || { video: { facingMode: { ideal: "environment" } }, audio: false };
    return nav.mediaDevices.getUserMedia(constraints).catch(function (err) {
      const c = classify(err).code;
      if ((c === "not_found" || err && err.name === "OverconstrainedError") && opts.fallback) return nav.mediaDevices.getUserMedia(opts.fallback);
      throw err;
    }).then(function (stream) {
      return new Promise(function (resolve, reject) {
        let done = false, timer = null;
        function finish(ok, err) {
          if (done) return; done = true; clearTimeout(timer);
          video.removeEventListener && video.removeEventListener("playing", onPlaying);
          if (ok) resolve({ stream: stream, track: stream.getVideoTracks ? stream.getVideoTracks()[0] : null });
          else { stop(stream); try { video.srcObject = null; } catch (e) {} reject(classify(err)); }
        }
        function onPlaying() { finish(true); }
        try {
          video.setAttribute && video.setAttribute("playsinline", ""); video.setAttribute && video.setAttribute("webkit-playsinline", "");
          video.muted = true; video.srcObject = stream;
        } catch (e) { finish(false, e); return; }
        video.addEventListener && video.addEventListener("playing", onPlaying);
        timer = setTimeout(function () { if (video.videoWidth > 0 && !video.paused) finish(true); else finish(false, { code: "no_frames" }); }, timeoutMs);
        const p = video.play && video.play();
        if (p && typeof p.then === "function") p.then(function () { if (video.videoWidth > 0) finish(true); }, function (err) { finish(false, err && err.name === "NotAllowedError" ? { code: "play_blocked" } : err); });
      });
    }, function (err) { throw classify(err); });
  }
  // Calls onEnd(classified) once if the running stream stops by itself.
  function watch(stream, onEnd) {
    let fired = false;
    const fire = function () { if (!fired) { fired = true; onEnd(classify({ code: "ended" })); } };
    (stream && stream.getVideoTracks ? stream.getVideoTracks() : []).forEach(function (t) { if (t.addEventListener) t.addEventListener("ended", fire); else t.onended = fire; });
    return function () { fired = true; };
  }
  return { start: start, stop: stop, watch: watch, classify: classify, MESSAGES: MESSAGES };
});
