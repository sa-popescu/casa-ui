// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isBlackScreenShown, setBlackScreen, setBlackScreenMode, setBlackScreenTouchLocked } from './blackScreen';
import { BLACK_SCREEN_PEEK_MS, BlackScreenLayer } from './BlackScreenLayer';

afterEach(() => {
  cleanup();
  act(() => setBlackScreenMode(false));
  setBlackScreenTouchLocked(false);
  window.sessionStorage.clear();
});

describe('BlackScreenLayer', () => {
  it('turns black when asked, and back at a tap only', () => {
    render(<BlackScreenLayer />);
    expect(screen.queryByTestId('device-black-screen')).toBeNull();

    act(() => setBlackScreen(true));
    fireEvent.click(screen.getByTestId('device-black-screen'));
    expect(isBlackScreenShown()).toBe(false);
    expect(screen.queryByTestId('device-black-screen')).toBeNull();

    // A key, the tablet's own wake key included, leaves it black.
    act(() => setBlackScreen(true));
    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: 'WakeUp', keyCode: 224 });
    expect(screen.getByTestId('device-black-screen')).toBeTruthy();
  });
});

describe('the black screen across a reload and the volume keys', () => {
  it('stays black when the volume or a media key is pressed', () => {
    render(<BlackScreenLayer />);
    act(() => setBlackScreen(true));
    fireEvent.keyDown(window, { key: 'AudioVolumeUp' });
    fireEvent.keyDown(window, { key: 'Unidentified', keyCode: 25 });
    fireEvent.keyDown(window, { key: 'MediaPlayPause' });
    expect(screen.getByTestId('device-black-screen')).toBeTruthy();
  });

  it('comes back black after a reload of the page, until something ends it', async () => {
    act(() => setBlackScreen(true));
    vi.resetModules();
    const reloaded = await import('./blackScreen');
    expect(reloaded.isBlackScreenShown()).toBe(true);
    reloaded.setBlackScreen(false);
    vi.resetModules();
    expect((await import('./blackScreen')).isBlackScreenShown()).toBe(false);
  });
});

describe('the camera black screen mode', () => {
  it('goes black again a while after the last touch, until the mode is turned off', () => {
    vi.useFakeTimers();
    render(<BlackScreenLayer />);
    act(() => setBlackScreenMode(true));
    expect(screen.getByTestId('device-black-screen')).toBeTruthy();

    // A tap shows the picture; touches keep it.
    fireEvent.click(screen.getByTestId('device-black-screen'));
    expect(screen.queryByTestId('device-black-screen')).toBeNull();
    act(() => vi.advanceTimersByTime(BLACK_SCREEN_PEEK_MS - 1000));
    fireEvent.pointerDown(window);
    act(() => vi.advanceTimersByTime(BLACK_SCREEN_PEEK_MS - 1000));
    expect(screen.queryByTestId('device-black-screen')).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId('device-black-screen')).toBeTruthy();

    // Off: the picture comes back and stays.
    act(() => setBlackScreenMode(false));
    act(() => vi.advanceTimersByTime(BLACK_SCREEN_PEEK_MS * 2));
    expect(screen.queryByTestId('device-black-screen')).toBeNull();
    vi.useRealTimers();
  });
});
