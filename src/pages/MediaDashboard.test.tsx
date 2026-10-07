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

  it('shows one player, the one that plays, and offers the others as a choice', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.living': { state: 'playing', mediaTitle: 'Sixteen Tons', rawAttributes: { friendly_name: 'Living' } },
          'media_player.kitchen': { state: 'idle', rawAttributes: { friendly_name: 'Kitchen' } },
          'media_player.attic': { state: 'unavailable', rawAttributes: { friendly_name: 'Attic' } },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.living', platform: 'cast', areaId: 'living' },
          { entityId: 'media_player.kitchen', platform: 'cast' },
          { entityId: 'media_player.attic', platform: 'cast' },
        ]}
        haAreas={[{ area_id: 'living', name: 'Living room' }]}
      />,
    );

    const nowPlaying = screen.getByRole('region', { name: 'Now playing' });
    expect(within(nowPlaying).getByTestId('media-card-entity:media_player.living')).not.toBeNull();
    // No list of the other players under it: they are the choices on the card.
    expect(screen.queryByTestId('media-card-entity:media_player.kitchen')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Other players' })).toBeNull();
    const choices = within(nowPlaying).getByRole('group', { name: 'Plays on' });
    expect(within(choices).getByRole('button', { name: 'Living · Living room' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(choices).getByRole('button', { name: 'Kitchen' }).getAttribute('aria-pressed')).toBe('false');
    // A player that does not answer is not a choice.
    expect(within(choices).queryByRole('button', { name: 'Attic' })).toBeNull();

    const radio = screen.getByTestId('radio-shelf');
    expect(nowPlaying.compareDocumentPosition(radio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the player that is chosen, and invites to play when it rests', () => {
    const onNavigate = vi.fn();
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.living': { state: 'idle', rawAttributes: { friendly_name: 'Living' } },
          'media_player.kitchen': { state: 'idle', rawAttributes: { friendly_name: 'Kitchen' } },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.living', platform: 'cast' },
          { entityId: 'media_player.kitchen', platform: 'cast' },
        ]}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByTestId('media-card-entity:media_player.kitchen')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Nothing is playing' })).not.toBeNull();
    // Nothing loaded: no readings that are not there.
    expect(screen.queryByText('No position reported')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the Library' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/media?tab=library');

    fireEvent.click(within(screen.getByRole('group', { name: 'Plays on' })).getByRole('button', { name: 'Living' }));
    expect(screen.getByTestId('media-card-entity:media_player.living')).not.toBeNull();
    expect(screen.queryByTestId('media-card-entity:media_player.kitchen')).toBeNull();
  });

  it('shows a resting player that is tapped, even while another one is paused', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.living': { state: 'paused', mediaTitle: 'Sixteen Tons', rawAttributes: { friendly_name: 'Living' } },
          'media_player.kitchen': { state: 'idle', rawAttributes: { friendly_name: 'Kitchen' } },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.living', platform: 'cast' },
          { entityId: 'media_player.kitchen', platform: 'cast' },
        ]}
      />,
    );

    // What plays or is paused leads when the page opens.
    expect(screen.getByTestId('media-card-entity:media_player.living')).not.toBeNull();

    const choices = screen.getByRole('group', { name: 'Plays on' });
    fireEvent.click(within(choices).getByRole('button', { name: 'Kitchen' }));
    expect(screen.getByTestId('media-card-entity:media_player.kitchen')).not.toBeNull();
    expect(screen.queryByTestId('media-card-entity:media_player.living')).toBeNull();
    expect(within(choices).getByRole('button', { name: 'Kitchen' }).getAttribute('aria-pressed')).toBe('true');

    // And back, by another tap.
    fireEvent.click(within(choices).getByRole('button', { name: /^Living/ }));
    expect(screen.getByTestId('media-card-entity:media_player.living')).not.toBeNull();
  });

  it('offers one choice per device, however many integrations reach it', () => {
    render(
      <MediaDashboard
        haConnected
        haStates={{
          'media_player.bravia': { state: 'off', rawAttributes: {} },
          'media_player.bravia_remote': { state: 'off', rawAttributes: {} },
          'media_player.kitchen': { state: 'idle', rawAttributes: { friendly_name: 'Kitchen' } },
        }}
        haEntityRegistry={[
          { entityId: 'media_player.bravia', platform: 'braviatv', deviceId: 'device-tv' },
          { entityId: 'media_player.bravia_remote', platform: 'androidtv_remote', deviceId: 'device-tv' },
          { entityId: 'media_player.kitchen', platform: 'cast' },
        ]}
        haDeviceRegistry={[{ id: 'device-tv', name: 'Bravia' }]}
      />,
    );

    const choices = within(screen.getByRole('group', { name: 'Plays on' })).getAllByRole('button');
    expect(choices.map((button) => button.textContent)).toEqual(['Kitchen', 'Bravia']);
  });

  it('opens the player from one place on its card and offers no room transfer there', () => {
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

    const card = screen.getByTestId('media-card-entity:media_player.living');
    const openButtons = within(card)
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-label')?.startsWith('Open '));
    expect(openButtons).toHaveLength(1);
    fireEvent.click(at(openButtons, 0));
    expect(onOpenPlayer).toHaveBeenCalledWith('media_player.living');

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
