import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MediaDashboard } from './MediaDashboard';

afterEach(cleanup);

/**
 * Rendered without an I18nProvider, so the page falls back to the default
 * English catalog.
 *
 * The rule these tests defend is the one the consumption page already lives
 * by: a value is drawn only when Home Assistant reported it. A player with no
 * artwork gets no stand-in cover, a player with no duration gets no progress
 * bar, and a player with no volume gets no slider parked at zero.
 */
describe('Media page', () => {
  it('says so plainly when the home has no media player', () => {
    const { container } = render(
      <MediaDashboard haConnected haStates={{ 'light.hall': { state: 'on' } }} />,
    );

    expect(screen.getByRole('heading', { name: 'No media players' })).not.toBeNull();
    expect(container.textContent).toContain('Home Assistant reports no media player');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names every missing reading instead of drawing a placeholder', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.mystery': { state: 'playing', rawAttributes: {} },
        }}
        haEntityRegistry={[{ entityId: 'media_player.mystery', platform: 'dlna_dmr' }]}
      />,
    );

    expect(screen.getAllByText('No artwork reported').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No title reported').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No artist reported').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No position reported').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No volume reported').length).toBeGreaterThan(0);
    // Nothing anywhere on the page pretends the track has started.
    expect(screen.queryByText('0:00 of 0:00')).toBeNull();
  });

  it('shows the readings that exist and leads with what is playing', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.speaker': {
            state: 'playing',
            mediaTitle: 'Sixteen Tons',
            mediaArtist: 'Tennessee Ernie Ford',
            mediaDuration: 154,
            mediaPosition: 30,
            volumeLevel: 42,
            rawAttributes: {},
          },
          'media_player.tv': { state: 'off', rawAttributes: {} },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.speaker', platform: 'cast' },
          { entityId: 'media_player.tv', platform: 'braviatv' },
        ]}
      />,
    );

    expect(screen.getAllByText('Sixteen Tons').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Tennessee Ernie Ford').length).toBeGreaterThan(0);
    // The playing card appears twice on purpose: once as the headline and once
    // in the room it belongs to.
    expect(screen.getAllByText('0:30 of 2:34').length).toBeGreaterThan(0);
    expect(screen.getAllByText('42%').length).toBeGreaterThan(0);
    expect(screen.queryByText('Nothing is playing')).toBeNull();
  });

  it('keeps every command inert while Home Assistant is unreachable', () => {
    const runHaCoordinatedCommand = vi.fn(async () => true);
    render(
      <MediaDashboard
        haConnected={false}
        haStates={{ 'media_player.speaker': { state: 'playing', rawAttributes: {} } }}
        haEntityRegistry={[{ entityId: 'media_player.speaker', platform: 'cast' }]}
        runHaCoordinatedCommand={runHaCoordinatedCommand}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Home Assistant is not connected' })).not.toBeNull();
    const playButton = screen.getAllByRole('button', { name: 'Pause' })[0];
    expect(playButton.hasAttribute('disabled')).toBe(true);
    playButton.click();
    expect(runHaCoordinatedCommand).not.toHaveBeenCalled();
  });
});
