// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { isBlackScreenShown, setBlackScreen, setBlackScreenTouchLocked } from './blackScreen';
import { BlackScreenLayer } from './BlackScreenLayer';

afterEach(() => {
  cleanup();
  act(() => setBlackScreen(false));
  setBlackScreenTouchLocked(false);
});

describe('BlackScreenLayer', () => {
  it('turns black when asked, and back at a tap or a key', () => {
    render(<BlackScreenLayer />);
    expect(screen.queryByTestId('device-black-screen')).toBeNull();

    act(() => setBlackScreen(true));
    fireEvent.click(screen.getByTestId('device-black-screen'));
    expect(isBlackScreenShown()).toBe(false);
    expect(screen.queryByTestId('device-black-screen')).toBeNull();

    act(() => setBlackScreen(true));
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.queryByTestId('device-black-screen')).toBeNull();
  });

  it('keeps black at a key while the touches are locked from another device', () => {
    render(<BlackScreenLayer />);
    act(() => setBlackScreen(true));
    setBlackScreenTouchLocked(true);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByTestId('device-black-screen')).toBeTruthy();
  });
});
