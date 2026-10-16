// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHaEntityStore } from '../../services/haEntityStore';
import { writeWallTabletSettings } from '../../services/wallTabletSettings';
import { isBlackScreenShown, setBlackScreen } from '../devices/blackScreen';
import { CameraBar } from './CameraBar';

afterEach(() => {
  cleanup();
  act(() => setBlackScreen(false));
  window.localStorage.clear();
});

const PLAYING = {
  'media_player.kitchen_tablet': {
    state: 'playing',
    rawAttributes: { friendly_name: 'Kitchen tablet', media_title: 'Lullaby', mass_player_type: 'player', supported_features: 1 },
  },
};

function renderBar() {
  const store = createHaEntityStore();
  render(<CameraBar store={store} connected callApi={vi.fn()} callService={vi.fn(async () => true)} />);
  return store;
}

describe('CameraBar', () => {
  it('always offers the black screen, and shows the music only while it plays', () => {
    const store = renderBar();
    expect(screen.queryByTestId('now-playing-card')).toBeNull();
    act(() => store.patch(PLAYING));
    expect(screen.getByTestId('now-playing-card').textContent).toContain('Lullaby');

    fireEvent.click(screen.getByTestId('camera-bar-black'));
    expect(isBlackScreenShown()).toBe(true);
  });

  it('leaves the music out where this device does not want it, the black screen stays', () => {
    writeWallTabletSettings({ babyMonitorPlayer: false });
    const store = renderBar();
    act(() => store.patch(PLAYING));
    expect(screen.queryByTestId('now-playing-card')).toBeNull();
    expect(screen.getByTestId('camera-bar-black')).toBeTruthy();
  });
});
