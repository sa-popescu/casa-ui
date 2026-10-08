// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useHaPanelBridgeConnection } from './useHaPanelBridgeConnection';

const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');

// A frame whose parent page takes messages and never answers.
function insideSilentFrame() {
  const postMessage = vi.fn();
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage } });
  return () => postMessage.mock.calls.map(([payload]) => (payload as { type: string }).type);
}

afterEach(() => {
  cleanup();
  if (originalParent) {
    Object.defineProperty(window, 'parent', originalParent);
  }
  vi.restoreAllMocks();
});

describe('the panel bridge and a parent page that has not answered', () => {
  it('asks the parent again when asked to connect', async () => {
    const posted = insideSilentFrame();
    const { result } = renderHook(() => useHaPanelBridgeConnection());
    expect(posted()).toEqual(['ha-panel-ready', 'ha-panel-request-sync']);

    await act(async () => result.current.connect());

    expect(posted()).toEqual([
      'ha-panel-ready',
      'ha-panel-request-sync',
      'ha-panel-ready',
      'ha-panel-request-sync',
    ]);
    // Until the parent answers there is still no connection to report.
    expect(result.current.isManagedByParent).toBe(false);
    expect(result.current.status).toBe('error');
  });

  it('posts to nobody on a page of its own', async () => {
    const postMessage = vi.spyOn(window, 'postMessage');
    const { result } = renderHook(() => useHaPanelBridgeConnection());

    await act(async () => result.current.connect());

    expect(postMessage).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
  });
});
