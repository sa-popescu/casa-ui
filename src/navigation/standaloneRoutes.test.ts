import { describe, expect, it, vi } from 'vitest';
import {
  BABY_MONITOR_ROUTE,
  buildDashboardLocation,
  buildStandaloneLocation,
  buildStandaloneNavigationState,
  isStandaloneRoute,
  leaveStandaloneRoute,
  readStandaloneRoute,
  wasOpenedInApp,
} from './standaloneRoutes';

describe('standalone routes', () => {
  it('reads the baby monitor from the route parameter', () => {
    expect(readStandaloneRoute('?route=%2Fbebe')).toBe(BABY_MONITOR_ROUTE);
    expect(readStandaloneRoute('?v=0.1.0&route=/bebe')).toBe(BABY_MONITOR_ROUTE);
  });

  it('ignores routes it does not know', () => {
    expect(readStandaloneRoute('')).toBeNull();
    expect(readStandaloneRoute('?route=/home')).toBeNull();
    expect(readStandaloneRoute('?route=https://example.test/bebe')).toBeNull();
    expect(isStandaloneRoute('/settings')).toBe(false);
    expect(isStandaloneRoute(null)).toBe(false);
  });

  it('keeps the document path, so a reload of the iframe lands on the view again', () => {
    const location = buildStandaloneLocation(BABY_MONITOR_ROUTE);
    // The test document is where the app was loaded from, as in production.
    expect(location.pathname).toBe(window.location.pathname);
    expect(readStandaloneRoute(location.search)).toBe(BABY_MONITOR_ROUTE);
  });

  it('goes back to the dashboard at the same document path, without the view', () => {
    const location = buildDashboardLocation();
    expect(location.pathname).toBe(window.location.pathname);
    expect(readStandaloneRoute(location.search)).toBeNull();
  });
});

describe('leaving a standalone view', () => {
  it('steps back in history when the app opened the view', () => {
    const navigate = vi.fn();
    leaveStandaloneRoute(navigate, buildStandaloneNavigationState());
    expect(navigate).toHaveBeenCalledExactlyOnceWith(-1);
  });

  it('replaces the view with Home after a deep link or a fresh load', () => {
    for (const state of [null, undefined, {}, { other: true }, 'opened']) {
      const navigate = vi.fn();
      leaveStandaloneRoute(navigate, state);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(buildDashboardLocation(), { replace: true });
    }
  });

  it('recognises only its own marker', () => {
    expect(wasOpenedInApp(buildStandaloneNavigationState())).toBe(true);
    expect(wasOpenedInApp({ 'casaui.standaloneOpenedInApp': 'yes' })).toBe(false);
    expect(wasOpenedInApp(null)).toBe(false);
  });
});
