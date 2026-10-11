// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHaEntityStore } from '../../services/haEntityStore';
import { BabyMonitorPlayerStrip } from './BabyMonitorPlayerStrip';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function renderStrip() {
  const store = createHaEntityStore();
  const callService = vi.fn(async () => true);
  render(<BabyMonitorPlayerStrip store={store} connected callService={callService} />);
  return { store, callService };
}

describe('BabyMonitorPlayerStrip', () => {
  it('draws nothing while nothing plays', () => {
    const { store } = renderStrip();
    expect(screen.queryByTestId('now-playing-card')).toBeNull();
    // A television in an app is not for this strip.
    act(() => store.patch({ 'media_player.tv': { state: 'playing', rawAttributes: { app_id: 'com.netflix.ninja' } } }));
    expect(screen.queryByTestId('now-playing-card')).toBeNull();
  });

  it('shows what plays, where, and takes the volume and the controls', () => {
    const { store, callService } = renderStrip();
    act(() =>
      store.patch({
        'media_player.kitchen_tablet': {
          state: 'playing',
          rawAttributes: {
            friendly_name: 'Kitchen tablet',
            media_title: 'Lullaby',
            mass_player_type: 'player',
            volume_level: 0.5,
            supported_features: 1 | 32,
          },
        },
      }),
    );

    const card = screen.getByTestId('now-playing-card');
    expect(card.textContent).toContain('Lullaby');
    expect(card.textContent).toContain('Kitchen tablet');
    // No previous on a player that has none.
    expect(screen.queryByRole('button', { name: 'Previous track' })).toBeNull();

    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '30' } });
    expect(callService).toHaveBeenCalledWith('media_player', 'volume_set', { entity_id: 'media_player.kitchen_tablet', volume_level: 0.3 });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(callService).toHaveBeenCalledWith('media_player', 'media_pause', { entity_id: 'media_player.kitchen_tablet' });
    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    expect(callService).toHaveBeenCalledWith('media_player', 'media_next_track', { entity_id: 'media_player.kitchen_tablet' });
  });
});
