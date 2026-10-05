// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useIdleScreensaver, type IdleScreensaverOptions } from './useIdleScreensaver';

const MINUTE = 60_000;

function renderIdle(initial: Partial<IdleScreensaverOptions> = {}) {
  return renderHook((options: IdleScreensaverOptions) => useIdleScreensaver(options), {
    initialProps: { enabled: true, idleMs: 2 * MINUTE, ...initial },
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 8, 30, 14, 0, 0));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useIdleScreensaver', () => {
  it('shows the screensaver once the delay passes with nobody touching the tablet', () => {
    const { result } = renderIdle();
    advance(2 * MINUTE - 1);
    expect(result.current.isIdle).toBe(false);
    advance(1);
    expect(result.current.isIdle).toBe(true);
  });

  it('starts the count again on every touch, key or wheel', () => {
    const { result } = renderIdle();
    advance(90_000);
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    advance(90_000);
    expect(result.current.isIdle).toBe(false);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    });
    advance(119_000);
    expect(result.current.isIdle).toBe(false);
    advance(1_000);
    expect(result.current.isIdle).toBe(true);
  });

  it('wakes on a key, which goes no further, and on wake()', () => {
    const { result } = renderIdle();
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);

    const reachedPage = vi.fn();
    document.addEventListener('keydown', reachedPage);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    document.removeEventListener('keydown', reachedPage);
    expect(result.current.isIdle).toBe(false);
    expect(reachedPage).not.toHaveBeenCalled();

    // The count starts over from the wake.
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);
    act(() => result.current.wake());
    expect(result.current.isIdle).toBe(false);
  });

  it('wakes and restarts the count when the motion sensor turns on', () => {
    const { result, rerender } = renderIdle({ motionState: 'off' });
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);

    rerender({ enabled: true, idleMs: 2 * MINUTE, motionState: 'on' });
    expect(result.current.isIdle).toBe(false);

    // Staying "on" is not new motion; the count runs.
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);

    // Motion while awake restarts the count too.
    rerender({ enabled: true, idleMs: 2 * MINUTE, motionState: 'off' });
    act(() => result.current.wake());
    advance(90_000);
    rerender({ enabled: true, idleMs: 2 * MINUTE, motionState: 'on' });
    advance(90_000);
    expect(result.current.isIdle).toBe(false);
    advance(30_000);
    expect(result.current.isIdle).toBe(true);
  });

  it('does nothing while off or paused, and a pause closes a showing screensaver', () => {
    const { result, rerender } = renderIdle({ enabled: false });
    advance(10 * MINUTE);
    expect(result.current.isIdle).toBe(false);

    rerender({ enabled: true, idleMs: 2 * MINUTE });
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);

    // The baby monitor opened, or Home is being edited.
    rerender({ enabled: true, idleMs: 2 * MINUTE, paused: true });
    expect(result.current.isIdle).toBe(false);
    advance(10 * MINUTE);
    expect(result.current.isIdle).toBe(false);

    rerender({ enabled: true, idleMs: 2 * MINUTE, paused: false });
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);
  });

  it('waits while something is busy (a video playing) and tries again later', () => {
    let busy = true;
    const { result } = renderIdle({ isBusy: () => busy });
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(false);
    busy = false;
    advance(2 * MINUTE);
    expect(result.current.isIdle).toBe(true);
  });

  it('follows a new delay from the moment it changes', () => {
    const { result, rerender } = renderIdle({ idleMs: 10 * MINUTE });
    advance(5 * MINUTE);
    rerender({ enabled: true, idleMs: MINUTE });
    advance(MINUTE - 1);
    expect(result.current.isIdle).toBe(false);
    advance(1);
    expect(result.current.isIdle).toBe(true);
  });

  it('shows at once when asked from outside, also with the mode off, and never over what pauses it', () => {
    const { result, rerender } = renderIdle({ enabled: false });
    expect(result.current.isIdle).toBe(false);
    act(() => result.current.sleep());
    expect(result.current.isIdle).toBe(true);
    act(() => result.current.wake());
    expect(result.current.isIdle).toBe(false);

    act(() => result.current.sleep());
    rerender({ enabled: false, idleMs: 2 * MINUTE, paused: true });
    expect(result.current.isIdle).toBe(false);
    // The pause ends: the request went with it.
    rerender({ enabled: false, idleMs: 2 * MINUTE, paused: false });
    expect(result.current.isIdle).toBe(false);
  });
});
