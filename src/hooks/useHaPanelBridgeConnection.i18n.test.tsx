// @vitest-environment jsdom

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A `t` whose identity changes, the way it does when a language catalog
// finishes loading after the first paint.
const i18n = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('../i18n/I18nProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../i18n/I18nProvider')>()),
  useI18n: () => ({ t: i18n.t }),
}));

import { useHaPanelBridgeConnection } from './useHaPanelBridgeConnection';

afterEach(() => {
  cleanup();
});

describe('Home Assistant panel bridge and the language catalogs', () => {
  it('keeps its callbacks when the translations change', () => {
    const { result, rerender } = renderHook(() => useHaPanelBridgeConnection());
    const before = {
      connect: result.current.connect,
      callService: result.current.callService,
      callApi: result.current.callApi,
      callRest: result.current.callRest,
      subscribeRegistryEvents: result.current.subscribeRegistryEvents,
    };

    i18n.t = (key: string) => `ro:${key}`;
    rerender();

    expect(result.current.connect).toBe(before.connect);
    expect(result.current.callService).toBe(before.callService);
    expect(result.current.callApi).toBe(before.callApi);
    expect(result.current.callRest).toBe(before.callRest);
    expect(result.current.subscribeRegistryEvents).toBe(before.subscribeRegistryEvents);
  });
});
