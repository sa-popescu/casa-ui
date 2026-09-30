import { describe, expect, it } from 'vitest';
import {
  redactClientMessage,
  redactClientStack,
  redactClientText,
  sanitizeClientRoute,
  stackTopFrame,
  truncateText,
  userAgentFamily,
} from './clientLogRedaction';

describe('client log redaction', () => {
  it('removes origins, so no remote access host reaches the log', () => {
    expect(redactClientText('GET https://abc123.ui.nabu.casa/api/states failed')).toBe('GET /api/states failed');
    expect(redactClientText('wss://home.duckdns.org:8123/api/websocket closed')).toBe('/api/websocket closed');
  });

  it('strips query strings and fragments but keeps a frame\'s line and column', () => {
    expect(redactClientText('at x (https://ha.local:8123/casaui_static/assets/a.js?v=12:3:4)')).toBe(
      'at x (/casaui_static/assets/a.js:3:4)',
    );
    expect(redactClientText('/auth/authorize?client_id=x&state=secret failed')).toBe('/auth/authorize failed');
    expect(redactClientText('/casaui#access_token=abc&expires_in=1800')).toBe('/casaui');
    expect(redactClientText('What? It failed')).toBe('What? It failed');
  });

  it('drops everything after token= or code= on its line', () => {
    expect(redactClientText('callback failed: token=abc.def and more')).toBe('callback failed: token=[redacted]');
    expect(redactClientText('oauth code=XYZ123&foo=1')).toBe('oauth code=[redacted]');
    expect(redactClientText('refresh_token=zzz')).toBe('refresh_token=[redacted]');
    expect(redactClientText('one token=abc\ntwo')).toBe('one token=[redacted]\ntwo');
  });

  it('redacts secret assignments, bearer tokens, JWTs and long opaque ids', () => {
    expect(redactClientText('password=hunter2 next')).toBe('password=[redacted] next');
    expect(redactClientText('Authorization: Bearer abc.def-ghi')).toBe('Authorization: Bearer [redacted]');
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    expect(redactClientText(`jwt ${jwt} end`)).toBe('jwt [redacted] end');
    const session = 'aB3_-'.repeat(8) + 'xyz';
    expect(redactClientText(`/api/casaui/tv/${session}/channels`)).toBe('/api/casaui/tv/[redacted]/channels');
    expect(redactClientText(`fingerprint ${'0f'.repeat(32)}`)).toBe('fingerprint [redacted]');
    expect(redactClientText('useHaPanelBridgeConnectionLongName')).toBe('useHaPanelBridgeConnectionLongName');
  });

  it('keeps a message on one line and within its length', () => {
    expect(redactClientMessage('boom\n2026-09-30 10:00:00 ERROR fake', 500)).toBe('boom 2026-09-30 10:00:00 ERROR fake');
    expect(redactClientMessage('x'.repeat(600), 500)).toHaveLength(500);
    expect(redactClientMessage('\u0000\u001b[31m  red  ', 500)).toBe('[31m red');
  });

  it('never splits a surrogate pair and replaces lone surrogates', () => {
    const cut = truncateText('a'.repeat(8) + '😀😀', 10);
    expect(cut).toBe('a'.repeat(8) + '…');
    expect(truncateText('x\uD800y', 10)).toBe('x�y');
  });

  it('keeps the first frames of a stack, each redacted', () => {
    const stack = [
      'TypeError: boom',
      '    at render (https://ha.local/casaui_static/assets/index-B8xKq2mZ.js:12:345)',
      '',
      ...Array.from({ length: 50 }, (_, index) => `    at f${index} (/a.js:${index}:1)`),
    ].join('\n');
    const redacted = redactClientStack(stack, 2000, 40) ?? '';
    const lines = redacted.split('\n');
    expect(lines).toHaveLength(40);
    expect(lines[1]).toBe('at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)');
    expect(redactClientStack('a\n'.repeat(10) + 'b'.repeat(100), 30, 40)).toBe(Array(10).fill('a').join('\n'));
    expect(redactClientStack('\n \n', 2000, 40)).toBeNull();
  });

  it('finds the first frame of Chrome and Firefox stacks', () => {
    expect(stackTopFrame('TypeError: x\nat render (/a.js:1:2)\nat b (/b.js:1:1)')).toBe('at render (/a.js:1:2)');
    expect(stackTopFrame('render@/a.js:1:2\nb@/b.js:1:1')).toBe('render@/a.js:1:2');
    expect(stackTopFrame(null)).toBe('');
  });

  it('turns a route into a path without query, fragment or ids', () => {
    expect(sanitizeClientRoute('/settings/advanced?token=abc#x')).toBe('/settings/advanced');
    expect(sanitizeClientRoute('https://ha.local/casaui_static/index.html?v=abc')).toBe('/casaui_static/index.html');
    expect(sanitizeClientRoute('/settings/devices/4f1c2b3a9d8e7f6a5b4c3d2e1f0a9b8c')).toBe('/settings/devices/:id');
    expect(sanitizeClientRoute('/rooms/living%20room')).toBe('/rooms/:id');
    expect(sanitizeClientRoute('')).toBe('/');
    expect(sanitizeClientRoute(`/${'segment/'.repeat(30)}`).length).toBeLessThanOrEqual(120);
  });

  it('names the browser family and the system, nothing more', () => {
    expect(
      userAgentFamily('Mozilla/5.0 (Linux; Android 14; Lenovo TB-X606F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Safari/537.36'),
    ).toBe('Chrome 131 / Android 14');
    expect(
      userAgentFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'),
    ).toBe('Safari 18 / iOS 18');
    expect(userAgentFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0')).toBe('Firefox 131 / Windows');
    expect(
      userAgentFamily('Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 Home Assistant/2024.10.1'),
    ).toBe('Home Assistant app / Android 13');
    expect(userAgentFamily('Mozilla/5.0 (Linux; Android 11; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/118.0 Safari/537.36')).toBe(
      'WebView 118 / Android 11',
    );
    expect(userAgentFamily('')).toBe('Unknown browser');
  });
});
