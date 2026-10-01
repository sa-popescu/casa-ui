import { describe, expect, it } from 'vitest';
import { isTvNavigationTarget, TV_ROUTE } from './tvRoute';

describe('TV route', () => {
  it('is Media with the TV tab, for browser and hash routes', () => {
    expect(isTvNavigationTarget(TV_ROUTE)).toBe(true);
    expect(isTvNavigationTarget('/media?tab=TV&x=1')).toBe(true);
    expect(isTvNavigationTarget('/local/casaui/index.html#/media?tab=tv')).toBe(true);
    expect(isTvNavigationTarget('https://ha.example.test/casaui/index.html#media?tab=tv')).toBe(true);
  });

  it('leaves the rest of Media and other pages alone', () => {
    expect(isTvNavigationTarget('/media')).toBe(false);
    expect(isTvNavigationTarget('/media?tab=radio')).toBe(false);
    expect(isTvNavigationTarget('/home?tab=tv')).toBe(false);
    expect(isTvNavigationTarget('')).toBe(false);
  });
});
