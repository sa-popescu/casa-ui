import { describe, expect, it } from 'vitest';
import { ingressCookie, parseHaAddon, parseHaAddonIngress, parseHaAddons, parseHaStore } from './haAddonsProtocol';
import { readAddonOptions } from '../pages/settings/homeAssistant/HaAddonPage';
import { sortAddons } from '../pages/settings/homeAssistant/HaAddonsPage';

describe('Home Assistant add-ons: the answers', () => {
  it('keeps only add-ons with a plain slug', () => {
    const listing = parseHaAddons({
      available: true,
      addons: [
        { slug: 'core_mosquitto', name: 'Mosquitto broker', state: 'started', update_available: true, version_latest: '6.5.0' },
        { slug: '../x', name: 'Bad' },
        'nothing',
      ],
    });
    expect(listing?.addons.map((addon) => addon.slug)).toEqual(['core_mosquitto']);
    expect(listing?.addons[0]?.updateAvailable).toBe(true);
    expect(parseHaAddons({ available: false, addons: [] })).toEqual({ available: false, addons: [] });
    expect(parseHaAddons({})).toBeNull();
  });

  it('puts updates first, then by name', () => {
    const rows = parseHaAddons({
      addons: [
        { slug: 'b', name: 'Beta' },
        { slug: 'a', name: 'Alpha' },
        { slug: 'z', name: 'Zeta', update_available: true },
      ],
    });
    expect(sortAddons(rows?.addons ?? []).map((row) => row.slug)).toEqual(['z', 'a', 'b']);
  });

  it('reads one add-on and drops a documentation link that is not https', () => {
    const addon = parseHaAddon({ slug: 'core_ssh', name: 'SSH', boot: 'manual', watchdog: true, options: { a: 1 }, url: 'javascript:alert(1)' });
    expect(addon?.boot).toBe('manual');
    expect(addon?.watchdog).toBe(true);
    expect(addon?.options).toEqual({ a: 1 });
    expect(addon?.url).toBeNull();
  });

  it('accepts only an ingress path of this Home Assistant', () => {
    expect(parseHaAddonIngress({ session: 'abc123', url: '/api/hassio_ingress/Tok-en_1/' })).toEqual({
      session: 'abc123',
      url: '/api/hassio_ingress/Tok-en_1/',
    });
    expect(parseHaAddonIngress({ session: 'abc', url: 'https://evil.example/' })).toBeNull();
    expect(parseHaAddonIngress({ session: 'a;b', url: '/api/hassio_ingress/x/' })).toBeNull();
    expect(ingressCookie('abc', true)).toBe('ingress_session=abc;path=/api/hassio_ingress/;SameSite=Strict;Secure');
  });

  it('reads the store with its repositories', () => {
    const store = parseHaStore({
      addons: [{ slug: 'core_samba', name: 'Samba', installed: false, available: false }],
      repositories: [{ slug: 'core', name: 'Official', url: 'https://x' }],
    });
    expect(store?.addons[0]).toMatchObject({ installed: false, installable: false });
    expect(store?.repositories).toEqual([{ slug: 'core', name: 'Official', url: 'https://x' }]);
  });

  it('checks an edited configuration before sending it', () => {
    expect(readAddonOptions('{"logins": []}')).toEqual({ options: { logins: [] } });
    expect(readAddonOptions('{logins: []}')).toEqual({ error: 'json' });
    expect(readAddonOptions('[1]')).toEqual({ error: 'object' });
    expect(readAddonOptions(JSON.stringify({ x: 'a'.repeat(64_001) }))).toEqual({ error: 'size' });
  });
});
