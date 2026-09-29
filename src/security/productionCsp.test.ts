import { describe, expect, it } from 'vitest';
import { buildProductionCsp, TV_LOGO_ORIGINS, TV_SERVICE_ORIGINS } from './contentSecurityPolicy';

function directive(policy: string, name: string) {
  return policy.split('; ').find((entry) => entry.startsWith(`${name} `)) ?? '';
}

describe('generated production CSP', () => {
  it('includes only configured HA origins and their websocket equivalents', () => {
    const policy = buildProductionCsp(['https://ha.example.test', 'javascript:alert(1)'], { service: [], logos: [] });
    expect(policy).toContain("connect-src 'self' https://ha.example.test wss://ha.example.test");
    expect(policy).not.toContain('javascript:');
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toContain('https:;');
  });

  it('lets the TV page reach the DigiTV service and the logo CDN, and nothing broader', () => {
    const policy = buildProductionCsp(['https://ha.example.test']);
    const [service] = TV_SERVICE_ORIGINS;
    const [logos] = TV_LOGO_ORIGINS;

    expect(directive(policy, 'connect-src')).toBe(
      `connect-src 'self' https://ha.example.test wss://ha.example.test ${service}`,
    );
    expect(directive(policy, 'media-src')).toBe(`media-src 'self' blob: https://ha.example.test ${service}`);
    expect(directive(policy, 'img-src')).toBe(`img-src 'self' data: blob: https://ha.example.test ${logos}`);
    // Shaka is bundled: no script host, no eval, no scheme-wide sources.
    expect(directive(policy, 'script-src')).toBe("script-src 'self'");
    expect(policy).not.toMatch(/\s(https?|wss?):(\s|;|$)/);
    expect(policy).not.toContain('*');
    // The logo CDN may be shown, not fetched from; the service is never an image source.
    expect(directive(policy, 'connect-src')).not.toContain(logos);
    expect(directive(policy, 'img-src')).not.toContain(service);
  });

  it('drops TV origins that are not plain https origins', () => {
    const policy = buildProductionCsp([], {
      service: ['http://192.168.0.50:8091', 'https://tv.example.test/path?token=secret'],
      logos: ['data:image/png;base64,AAAA', 'https://logos.example.test'],
    });
    expect(directive(policy, 'connect-src')).toBe("connect-src 'self' https://tv.example.test");
    expect(directive(policy, 'img-src')).toBe("img-src 'self' data: blob: https://logos.example.test");
    expect(policy).not.toContain('192.168.0.50');
    expect(policy).not.toContain('token');
  });
});
