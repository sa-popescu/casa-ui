import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_FEATURE_GROUPING, MEDIA_FEATURE_PAUSE, MEDIA_FEATURE_PLAY, MEDIA_FEATURE_VOLUME_SET } from '../components/widgets/mediaCardModel';
import type { HaCoordinatedCommandArgs } from '../components/dashboard/mainboard/useMediaCommands';
import { MediaDashboard } from './MediaDashboard';
import { at } from '../test/must';

// The radio shelf needs its provider; a marker is enough to check where it
// sits and that it leads to the Radio page.
vi.mock('../compact/radio/RadioShelf', () => ({
  RadioShelf: ({ onOpenPage }: { onOpenPage: () => void }) => (
    <section aria-label="Radio shelf" data-testid="radio-shelf">
      <button type="button" onClick={onOpenPage}>
        All stations
      </button>
    </section>
  ),
}));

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
  it('leads to the music library and the Radio page', () => {
    const onNavigate = vi.fn();
    render(
      <MediaDashboard
        haConnected
        haStates={{ 'media_player.kitchen': { state: 'idle', rawAttributes: { friendly_name: 'Kitchen speaker' } } }}
        onNavigate={onNavigate}
      />,
    );

    const views = screen.getByRole('navigation', { name: 'Media views' });
    expect(within(views).getByRole('button', { name: 'Now playing' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(views).getByRole('button', { name: 'Library' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/media?tab=library');

    fireEvent.click(within(screen.getByTestId('radio-shelf')).getByRole('button', { name: 'All stations' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/media?tab=radio');
  });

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

    expect(screen.getByText('Sixteen Tons')).not.toBeNull();
    expect(screen.getByText('Tennessee Ernie Ford')).not.toBeNull();
    expect(screen.getByText('0:30 of 2:34')).not.toBeNull();
    expect(screen.getByText('42%')).not.toBeNull();
    expect(screen.queryByText('Nothing is playing')).toBeNull();
  });

  it('draws a playing player once, under Now playing, and puts the radio after it', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.living': { state: 'playing', mediaTitle: 'Sixteen Tons', rawAttributes: {} },
          'media_player.kitchen': { state: 'idle', rawAttributes: {} },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.living', platform: 'cast', areaId: 'living' },
          { entityId: 'media_player.kitchen', platform: 'cast', areaId: 'living' },
        ]}
        haAreas={[{ area_id: 'living', name: 'Living room' }]}
      />,
    );

    expect(screen.getAllByTestId('media-card-entity:media_player.living')).toHaveLength(1);
    const nowPlaying = screen.getByRole('region', { name: 'Now playing' });
    const others = screen.getByRole('region', { name: 'Other players' });
    expect(within(nowPlaying).getByTestId('media-card-entity:media_player.living')).not.toBeNull();
    expect(within(others).queryByTestId('media-card-entity:media_player.living')).toBeNull();
    expect(within(others).getByTestId('media-card-entity:media_player.kitchen')).not.toBeNull();
    // The room heading counts the one card below it, not the playing player.
    expect(within(others).getByText('1 player')).not.toBeNull();

    const radio = screen.getByTestId('radio-shelf');
    expect(nowPlaying.compareDocumentPosition(radio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('counts players the way it draws them: one per device', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.bravia': { state: 'off', rawAttributes: {} },
          'media_player.bravia_remote': { state: 'off', rawAttributes: {} },
          'media_player.kitchen': { state: 'idle', rawAttributes: {} },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.bravia', platform: 'braviatv', deviceId: 'device-tv' },
          { entityId: 'media_player.bravia_remote', platform: 'androidtv_remote', deviceId: 'device-tv' },
          { entityId: 'media_player.kitchen', platform: 'cast' },
        ]}
        haDeviceRegistry={[{ id: 'device-tv', name: 'Bravia' }]}
      />,
    );

    expect(screen.getByTestId('media-page-header').textContent).toContain('2 players');
  });

  it('opens a player from one place on its card and offers no room transfer there', () => {
    const onOpenPlayer = vi.fn();
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.living': {
            state: 'playing',
            supportedFeatures: MEDIA_FEATURE_PLAY | MEDIA_FEATURE_PAUSE | MEDIA_FEATURE_GROUPING,
            rawAttributes: { friendly_name: 'Living' },
          },
          'media_player.kitchen': {
            state: 'idle',
            supportedFeatures: MEDIA_FEATURE_PLAY | MEDIA_FEATURE_GROUPING,
            rawAttributes: { friendly_name: 'Kitchen' },
          },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.living', platform: 'sonos' },
          { entityId: 'media_player.kitchen', platform: 'sonos' },
        ]}
        runHaCoordinatedCommand={vi.fn(async () => true)}
        onOpenPlayer={onOpenPlayer}
      />,
    );

    const kitchenCard = screen.getByTestId('media-card-entity:media_player.kitchen');
    const openButtons = within(kitchenCard)
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-label')?.startsWith('Open '));
    expect(openButtons).toHaveLength(1);
    fireEvent.click(at(openButtons, 0));
    expect(onOpenPlayer).toHaveBeenCalledWith('media_player.kitchen');

    expect(screen.queryByRole('button', { name: 'Player settings' })).toBeNull();
    expect(screen.queryByText('Send to another room')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Send to/ })).toBeNull();
  });

  it('sends the volume once, when the slider is let go', () => {
    const runHaCoordinatedCommand = vi.fn(async (_args: HaCoordinatedCommandArgs) => true);
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.speaker': {
            state: 'playing',
            supportedFeatures: MEDIA_FEATURE_PLAY | MEDIA_FEATURE_PAUSE | MEDIA_FEATURE_VOLUME_SET,
            volumeLevel: 42,
            rawAttributes: { friendly_name: 'Speaker' },
          },
        }}
        haEntityRegistry={[{ entityId: 'media_player.speaker', platform: 'cast' }]}
        runHaCoordinatedCommand={runHaCoordinatedCommand}
      />,
    );

    const slider = screen.getByRole('slider', { name: /^Volume for/ });
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '50' } });
    fireEvent.change(slider, { target: { value: '55' } });
    fireEvent.change(slider, { target: { value: '60' } });
    expect(runHaCoordinatedCommand).not.toHaveBeenCalled();
    // The slider follows the finger while it moves.
    expect(screen.getByText('60%')).not.toBeNull();

    fireEvent.pointerUp(window);
    expect(runHaCoordinatedCommand).toHaveBeenCalledTimes(1);
    expect(at(runHaCoordinatedCommand.mock.calls, 0)[0]).toMatchObject({
      entityId: 'media_player.speaker',
      service: 'volume_set',
      payload: { volume_level: 0.6 },
    });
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
    const playButton = at(screen.getAllByRole('button', { name: 'Pause' }), 0);
    expect(playButton.hasAttribute('disabled')).toBe(true);
    playButton.click();
    expect(runHaCoordinatedCommand).not.toHaveBeenCalled();
  });
});
