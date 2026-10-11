// @vitest-environment jsdom

import { cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_PAGE_STORAGE_KEY } from '../navigation/lastPage';
import { BABY_MONITOR_ROUTE, readStandaloneRoute } from '../navigation/standaloneRoutes';
import { useResumeLastPage } from './useResumeLastPage';

// The view the document was loaded onto is read once, at startup; each test
// says what it was.
const entry = vi.hoisted(() => ({ standalone: null as string | null }));
vi.mock('../navigation/standaloneRoutes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../navigation/standaloneRoutes')>()),
  readEntryStandaloneRoute: () => entry.standalone,
}));

function mountBoard(onNavigate: (route: string) => void) {
  return renderHook(
    () => {
      useResumeLastPage({ page: '/home', onNavigate, always: true });
      return readStandaloneRoute(useLocation().search);
    },
    { wrapper: MemoryRouter },
  );
}

describe('useResumeLastPage', () => {
  beforeEach(() => {
    entry.standalone = null;
    window.localStorage.setItem(
      LAST_PAGE_STORAGE_KEY,
      JSON.stringify({ page: '/rooms', standalone: BABY_MONITOR_ROUTE, at: Date.now() }),
    );
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('brings back the page and the baby monitor after a reload of the whole app', () => {
    const onNavigate = vi.fn();
    const { result } = mountBoard(onNavigate);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/rooms');
    expect(result.current).toBe(BABY_MONITOR_ROUTE);
  });

  it('does not reopen the baby monitor when Back left it after a load straight onto it', () => {
    // The board mounts for the first time when the monitor closes.
    entry.standalone = BABY_MONITOR_ROUTE;
    const onNavigate = vi.fn();
    const { result } = mountBoard(onNavigate);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/rooms');
    expect(result.current).toBeNull();
  });
});
