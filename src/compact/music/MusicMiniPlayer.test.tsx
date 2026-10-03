import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../types/ha';
import { MusicMiniPlayer } from './MusicMiniPlayer';

const TV = 'media_player.living_room_tv';
const LAPTOP = 'media_player.casa_ui_laptop_2';

let radio: Record<string, unknown>;
let agent: Record<string, unknown> | null;
vi.mock('../radio/RadioPlayerContext', () => ({ useRadioPlayer: () => radio }));
vi.mock('../devices/DeviceAgent', () => ({ useDeviceAgent: () => agent }));

const player = (state: string, title: string, volume = 0.5) =>
  ({ state, rawAttributes: { media_title: title, media_artist: 'Iggy Pop', volume_level: volume } }) as unknown as HaEntityStateMap[string];

function renderMini(states: HaEntityStateMap, props: { hidden?: boolean } = {}) {
  const callService = vi.fn(async () => true);
  const onOpen = vi.fn();
  render(
    <I18nProvider>
      <div className="cx-app">
        <MusicMiniPlayer states={states} connected callService={callService} onOpen={onOpen} {...props} />
      </div>
    </I18nProvider>,
  );
  return { callService, onOpen };
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  radio = {
    players: [
      { entityId: TV, name: 'Living Room TV' },
      { entityId: LAPTOP, name: 'Casa UI Laptop' },
    ],
    status: 'idle',
    station: null,
    activeTarget: null,
  };
  agent = { info: { musicPlayer: LAPTOP } };
});

afterEach(() => cleanup());

describe('MusicMiniPlayer', () => {
  it('shows what this device plays and controls it', () => {
    const { callService, onOpen } = renderMini({ [LAPTOP]: player('playing', 'The Passenger'), [TV]: player('idle', '') });
    const mini = screen.getByRole('region', { name: 'Music playing' });
    expect(mini.textContent).toContain('The Passenger');
    expect(mini.textContent).toContain('Iggy Pop');
    expect(mini.textContent).toContain('This device');

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous track' }));
    expect(callService.mock.calls).toEqual([
      ['media_player', 'media_pause', { entity_id: LAPTOP }],
      ['media_player', 'media_next_track', { entity_id: LAPTOP }],
      ['media_player', 'media_previous_track', { entity_id: LAPTOP }],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Open Media: The Passenger' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('follows the player the library last played on, paused too', () => {
    window.localStorage.setItem('casaui.music.player.v1', TV);
    const { callService } = renderMini({ [LAPTOP]: player('idle', ''), [TV]: player('paused', 'Lust for Life') });
    expect(screen.getByRole('region', { name: 'Music playing' }).textContent).toContain('Paused on Living Room TV');
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(callService).toHaveBeenCalledWith('media_player', 'media_play', { entity_id: TV });
  });

  it('stays away when nothing plays, on the page that shows it in full, and for the radio’s player', () => {
    renderMini({ [LAPTOP]: player('idle', ''), [TV]: player('idle', '') });
    expect(screen.queryByTestId('music-mini-player')).toBeNull();
    cleanup();

    renderMini({ [LAPTOP]: player('playing', 'The Passenger') }, { hidden: true });
    expect(screen.queryByTestId('music-mini-player')).toBeNull();
    cleanup();

    window.localStorage.setItem('casaui.music.player.v1', TV);
    radio = { ...radio, status: 'playing', station: { uri: 'library://radio/1', name: 'Radio' }, activeTarget: { kind: 'player', entityId: TV } };
    agent = null;
    renderMini({ [TV]: player('playing', 'Radio România Cultural') });
    expect(screen.queryByTestId('music-mini-player')).toBeNull();
  });
});
