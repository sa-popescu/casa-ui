# Security headers for production

The policy in the `index.html` file is the development fallback. During `vite build` it is replaced with a strict policy. For an external installation, declare the origins actually needed, separated by commas:

```text
VITE_CSP_ALLOWED_ORIGINS=https://ha.example.test,https://tiles.example.test
```

Without this variable, the build allows same-origin connections only. The server should still send the following header, because `frame-ancestors` cannot be applied through `<meta>`.

## Home Assistant panel (recommended)

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; frame-src 'self'; manifest-src 'self'
Referrer-Policy: strict-origin-when-cross-origin
X-Content-Type-Options: nosniff
Permissions-Policy: camera=(), microphone=(), geolocation=(self), publickey-credentials-get=(self)
```

## External OAuth installation

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://HA_ORIGIN; media-src 'self' blob: https://HA_ORIGIN; connect-src 'self' https://HA_ORIGIN wss://HA_ORIGIN; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; frame-src 'self'; manifest-src 'self'
```

If maps, CDNs or streams on distinct origins are used, add them individually to the directives that need them. Do not use wildcards or `unsafe-eval`. `frame-ancestors` must be sent as an HTTP header: it cannot be applied in `<meta>` tags.
