// Same-origin proxy for flight sources that need a server-held key (kept apart from api/flight-radar.js,
// which holds no credentials). The key comes only from the Vercel environment variable FLYITALYADSB_API_KEY;
// it is never sent to the browser, logged, or stored in the repository.
// FlyItalyADSB: ADS-B Exchange v2-compatible endpoint (ac/now), CC BY-SA 4.0, free key: 30 requests/min, 300k/month.
const PROVIDERS = Object.freeze({
  flyitalyadsb: { base: "https://api.flyitalyadsb.com/api/aircraft/v2/lat/", env: "FLYITALYADSB_API_KEY" }
});

export default async function handler(req, res) {
  // A short shared CDN cache lets many visitors of the same place share one upstream request (free quota).
  res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=15");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") return res.status(405).json({ error: "method_not_allowed" });

  const provider = String(req.query?.provider || "");
  const p = PROVIDERS[provider];
  if (!p) return res.status(400).json({ error: "invalid_provider" });
  const key = (typeof process !== "undefined" && process.env && process.env[p.env]) || "";
  if (!key) { res.setHeader("Cache-Control", "no-store"); return res.status(503).json({ error: "provider_not_configured", provider }); }

  const lat = Number(req.query?.lat), lon = Number(req.query?.lon), radius = Number(req.query?.radius);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180 ||
      !Number.isInteger(radius) || radius < 1 || radius > 250) return res.status(400).json({ error: "invalid_parameters" });

  const url = p.base + lat.toFixed(4) + "/lon/" + lon.toFixed(4) + "/dist/" + radius;
  try {
    const upstream = await fetch(url, { headers: { Accept: "application/json", "x-api-key": key }, signal: AbortSignal.timeout(12000) });
    if (!upstream.ok) {
      const retryAfter = upstream.headers.get("Retry-After");
      if (retryAfter) res.setHeader("Retry-After", retryAfter);
      const status = upstream.status === 429 ? 429 : 502;
      return res.status(status).json({ error: upstream.status === 429 ? "provider_rate_limited" : (upstream.status === 401 || upstream.status === 403 ? "provider_key_rejected" : "provider_error"), provider, provider_status: upstream.status });
    }
    let payload;
    try { payload = await upstream.json(); } catch (e) { return res.status(502).json({ error: "invalid_provider_payload", provider, detail: "not_json" }); }
    if (!payload || !Array.isArray(payload.ac)) return res.status(502).json({ error: "invalid_provider_payload", provider });
    res.setHeader("X-Flight-Data-Provider", provider);
    return res.status(200).json(payload);
  } catch (error) {
    return res.status(502).json({ error: error?.name === "TimeoutError" ? "provider_timeout" : "provider_unreachable", provider });
  }
}
