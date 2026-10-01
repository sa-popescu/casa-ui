// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScreenWakeLock } from './useScreenWakeLock';
import { at } from '../test/must';

class FakeSentinel {
  released = false;
  private listeners: Array<() => void> = [];
  release = vi.fn(async () => {
    this.drop();
  });
  addEventListener(_type: 'release', listener: () => void) {
    this.listeners.push(listener);
  }
  // What the browser does when the page is hidden.
  drop() {
    if (this.released) return;
    this.released = true;
    this.listeners.forEach((listener) => listener());
  }
}

let visibility: DocumentVisibilityState = 'visible';
const sentinels: FakeSentinel[] = [];
const request = vi.fn(async () => {
  const sentinel = new FakeSentinel();
  sentinels.push(sentinel);
  return sentinel;
});

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

// Lets the pending request promises settle.
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  visibility = 'visible';
  sentinels.length = 0;
  request.mockClear();
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
});

afterEach(() => {
  delete (navigator as { wakeLock?: unknown }).wakeLock;
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('useScreenWakeLock', () => {
  it('holds a screen lock while active and releases it on leave', async () => {
    const { unmount } = renderHook(() => useScreenWakeLock(true));
    await flush();
    expect(request).toHaveBeenCalledExactlyOnceWith('screen');
    expect(at(sentinels, 0).released).toBe(false);

    unmount();
    expect(at(sentinels, 0).release).toHaveBeenCalledTimes(1);
    expect(at(sentinels, 0).released).toBe(true);
  });

  it('asks again when the page becomes visible after the browser dropped the lock', async () => {
    renderHook(() => useScreenWakeLock(true));
    await flush();

    setVisibility('hidden');
    at(sentinels, 0).drop();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    expect(at(sentinels, 1).released).toBe(false);
  });

  it('does not stack locks while one is held', async () => {
    renderHook(() => useScreenWakeLock(true));
    await flush();
    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('waits for the page to be visible before asking', async () => {
    visibility = 'hidden';
    renderHook(() => useScreenWakeLock(true));
    await flush();
    expect(request).not.toHaveBeenCalled();

    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('releases a lock that arrives after the view has gone', async () => {
    let resolve: (sentinel: FakeSentinel) => void = () => undefined;
    request.mockImplementationOnce(() => new Promise<FakeSentinel>((done) => {
      resolve = done;
    }));
    const { unmount } = renderHook(() => useScreenWakeLock(true));
    unmount();

    const late = new FakeSentinel();
    resolve(late);
    await flush();
    expect(late.release).toHaveBeenCalledTimes(1);
  });

  it('does nothing while inactive, and releases when it turns inactive', async () => {
    const { rerender } = renderHook(({ active }) => useScreenWakeLock(active), { initialProps: { active: false } });
    await flush();
    expect(request).not.toHaveBeenCalled();

    rerender({ active: true });
    await flush();
    expect(request).toHaveBeenCalledTimes(1);

    rerender({ active: false });
    expect(at(sentinels, 0).released).toBe(true);
  });

  it('stays silent when the browser refuses or has no wake lock', async () => {
    request.mockRejectedValueOnce(new DOMException('Not allowed', 'NotAllowedError'));
    const { unmount } = renderHook(() => useScreenWakeLock(true));
    await flush();
    unmount();

    delete (navigator as { wakeLock?: unknown }).wakeLock;
    expect(() => renderHook(() => useScreenWakeLock(true)).unmount()).not.toThrow();
  });
});
