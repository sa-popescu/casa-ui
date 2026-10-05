import { describe, expect, it } from 'vitest';
import { LAST_PAGE_RESUME_MS, pageToResume, parseLastPage } from './lastPage';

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
});
