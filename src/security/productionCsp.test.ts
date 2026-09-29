import { describe, expect, it } from 'vitest';
import { buildProductionCsp, TV_LOGO_ORIGINS } from './contentSecurityPolicy';

function directive(policy: string, name: string) {
  return policy.split('; ').find((entry) => entry.startsWith(`${name} `)) ?? '';
}

describe('generated production CSP', () => {
  it('includes only configured HA origins and their websocket equivalents', () => {
    const policy = buildProductionCsp(['https://ha.example.test', 'javascript:alert(1)'], []);
    expect(policy).toContain("connect-src 'self' https://ha.example.test wss://ha.example.test");
    expect(policy).not.toContain('javascript:');
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toContain('https:;');
  });

  it('lets the TV page show the logo CDN and fetch nothing beyond Home Assistant', () => {
    const policy = buildProductionCsp(['https://ha.example.test']);
    const [logos] = TV_LOGO_ORIGINS;

    // The TV relay answers on Home Assistant's own origin: no extra origin to
    // fetch or play from.
    expect(directive(policy, 'connect-src')).toBe("connect-src 'self' https://ha.example.test wss://ha.example.test");
    expect(directive(policy, 'media-src')).toBe("media-src 'self' blob: https://ha.example.test");
    expect(directive(policy, 'img-src')).toBe(`img-src 'self' data: blob: https://ha.example.test ${logos}`);
    expect(policy).not.toContain('digitv');
    // Shaka is bundled: no script host, no eval, no scheme-wide sources.
    expect(directive(policy, 'script-src')).toBe("script-src 'self'");
    expect(policy).not.toMatch(/\s(https?|wss?):(\s|;|$)/);
    expect(policy).not.toContain('*');
  });

  it('keeps only plain https logo origins', () => {
    const policy = buildProductionCsp([], [
      'data:image/png;base64,AAAA',
      'http://192.168.0.50:8091',
      'https://logos.example.test/x?token=1',
    ]);
    expect(directive(policy, 'img-src')).toBe("img-src 'self' data: blob: https://logos.example.test");
    expect(directive(policy, 'connect-src')).toBe("connect-src 'self'");
    expect(policy).not.toContain('192.168.0.50');
    expect(policy).not.toContain('token');
  });
});
