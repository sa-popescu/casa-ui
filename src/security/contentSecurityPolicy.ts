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
 * The provider CDN host that serves the channel logos the TV page shows
 * (src/compact/tv). Shown only, never fetched: the channels, manifests,
 * segments and licences themselves come through Casa UI's relay on Home
 * Assistant's own origin, which 'self' already covers.
 */
export const TV_LOGO_ORIGINS = ['https://do-static-03-cdn.rcs-rds.ro'] as const;

function withSources(base: string, sources: readonly string[]) {
  return sources.length > 0 ? `${base} ${sources.join(' ')}` : base;
}

export function buildProductionCsp(
  configuredOrigins: readonly string[],
  tvLogoOrigins: readonly string[] = TV_LOGO_ORIGINS,
) {
  const origins = uniqueOrigins(configuredOrigins);
  const websocketOrigins = origins.map((origin) => origin.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:'));
  // Only https logo origins: an http one would be mixed content on an https
  // Home Assistant anyway.
  const tvLogos = uniqueOrigins(tvLogoOrigins).filter(
    (origin) => origin.startsWith('https:') && !origins.includes(origin),
  );
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    withSources("img-src 'self' data: blob:", [...origins, ...tvLogos]),
    withSources("media-src 'self' blob:", origins),
    withSources("connect-src 'self'", [...origins, ...websocketOrigins]),
    "worker-src 'self' blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'self'",
    "manifest-src 'self'",
  ].join('; ');
}
