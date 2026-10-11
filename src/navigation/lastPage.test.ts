import { describe, expect, it } from 'vitest';
import { LAST_PAGE_RESUME_MS, pageToResume, parseLastPage, standaloneToResume } from './lastPage';

const NOW = 1_791_230_000_000;

describe('the page kept for a reload', () => {
  it('reads what it saved and refuses anything else', () => {
    expect(parseLastPage(JSON.stringify({ page: '/media?tab=radio', standalone: '/bebe', at: NOW }))).toEqual({
      page: '/media?tab=radio',
      standalone: '/bebe',
      at: NOW,
    });
    // An unknown view over the board is dropped; the page stays.
    expect(parseLastPage(JSON.stringify({ page: '/rooms', standalone: '/admin', at: NOW }))?.standalone).toBeNull();
    expect(parseLastPage(JSON.stringify({ page: 'https://example.com/', standalone: null, at: NOW }))).toBeNull();
    expect(parseLastPage(JSON.stringify({ page: '//example.com', standalone: null, at: NOW }))).toBeNull();
    expect(parseLastPage(JSON.stringify({ page: '/rooms', standalone: null, at: 'now' }))).toBeNull();
    expect(parseLastPage('not json')).toBeNull();
    expect(parseLastPage(null)).toBeNull();
  });

  it('comes back after a reload, starts on Home after a long absence, and always comes back on a wall tablet', () => {
    const saved = { page: '/rooms', standalone: '/bebe', at: NOW };
    expect(pageToResume(saved, NOW + 2 * 60_000, false)).toEqual(saved);
    expect(pageToResume(saved, NOW + LAST_PAGE_RESUME_MS + 1, false)).toBeNull();
    expect(pageToResume(saved, NOW + 24 * 3600_000, true)).toEqual(saved);
    expect(pageToResume(null, NOW, true)).toBeNull();
  });

  it('opens the baby monitor again after a reload of the whole app', () => {
    const saved = { page: '/rooms', standalone: '/bebe', at: NOW };
    expect(standaloneToResume(saved, null, null)).toBe('/bebe');
    expect(standaloneToResume({ ...saved, standalone: null }, null, null)).toBeNull();
    // Already showing: nothing to open.
    expect(standaloneToResume(saved, '/bebe', '/bebe')).toBeNull();
  });

  it('leaves the baby monitor closed once Back left it after a load straight onto it', () => {
    // The board mounts only now, and the record still names the monitor.
    const saved = { page: '/rooms', standalone: '/bebe', at: NOW };
    expect(standaloneToResume(saved, null, '/bebe')).toBeNull();
  });
});
