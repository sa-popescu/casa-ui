function normalizeCspOrigin(value: string) {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

function uniqueOrigins(values: readonly string[]) {
  return [...new Set(values.map(normalizeCspOrigin).filter((value): value is string => Boolean(value)))];
}

/**
 * The owner's DigiTV service, played by the TV page (src/compact/tv). It is
 * reachable on the home network only. Its API, the DASH manifests and segments
 * and the Widevine licences all come from this one origin, so it is the only
 * extra origin Casa UI may fetch from. Shaka plays through MediaSource blob:
 * URLs, which media-src already allows; the origin is listed there too so a
 * direct <video src> of the same service is not refused.
 */
export const TV_SERVICE_ORIGINS = ['https://digitv.bluemouse.cc'] as const;

/** The provider CDN host that serves the channel logos listed by /channels. */
export const TV_LOGO_ORIGINS = ['https://do-static-03-cdn.rcs-rds.ro'] as const;

export type TvCspOrigins = {
  service: readonly string[];
  logos: readonly string[];
};

const DEFAULT_TV_CSP_ORIGINS: TvCspOrigins = { service: TV_SERVICE_ORIGINS, logos: TV_LOGO_ORIGINS };

function withSources(base: string, sources: readonly string[]) {
  return sources.length > 0 ? `${base} ${sources.join(' ')}` : base;
}

export function buildProductionCsp(
  configuredOrigins: readonly string[],
  tvOrigins: TvCspOrigins = DEFAULT_TV_CSP_ORIGINS,
) {
  const origins = uniqueOrigins(configuredOrigins);
  const websocketOrigins = origins.map((origin) => origin.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:'));
  // Only https origins for the TV: an http one would be mixed content on an
  // https Home Assistant anyway, and nothing on the page should need it.
  const tvService = uniqueOrigins(tvOrigins.service).filter(
    (origin) => origin.startsWith('https:') && !origins.includes(origin),
  );
  const tvLogos = uniqueOrigins(tvOrigins.logos).filter(
    (origin) => origin.startsWith('https:') && !origins.includes(origin),
  );
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    withSources("img-src 'self' data: blob:", [...origins, ...tvLogos]),
    withSources("media-src 'self' blob:", [...origins, ...tvService]),
    withSources("connect-src 'self'", [...origins, ...websocketOrigins, ...tvService]),
    "worker-src 'self' blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
}
