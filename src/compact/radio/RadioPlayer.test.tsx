import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { at } from '../../test/must';
import type { HaEntityStateMap } from '../../types/ha';
import { RadioMiniPlayer } from './RadioMiniPlayer';
import { RadioPlayerProvider } from './RadioPlayerContext';
import { RadioSection } from './RadioSection';

type ProviderProps = ComponentProps<typeof RadioPlayerProvider>;
type Station = { uri: string; name: string; favorite: boolean; logo: null };
type Message = Record<string, unknown>;

const TV = 'media_player.living_room_tv';
const SIGNED = '/api/casaui/radio/stream?uri=library%3A%2F%2Fradio%2F51&authSig=x';

let handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>;
let audios: HTMLMediaElement[];
let library: Station[];

function defaultApi(overrides: Partial<Record<string, (message: Message) => unknown>> = {}) {
  return vi.fn(async (message: Message) => {
    const override = overrides[message.type as string];
    if (override) return override(message);
    if (message.type === 'casaui/radio/stations') return { stations: library.map((station) => ({ ...station })) };
    if (message.type === 'auth/sign_path') return { path: SIGNED };
    if (message.type === 'casaui/radio/favorite') {
      library = library.map((station) =>
        station.uri === message.uri ? { ...station, favorite: message.favorite === true } : station,
      );
      return { uri: message.uri, favorite: message.favorite };
    }
    return null;
  });
}

function renderRadio({
  callApi = defaultApi(),
  callService = vi.fn(async () => true),
  supportsRadioStream = true,
  states = {},
  withPlayer = false,
}: {
  callApi?: ReturnType<typeof defaultApi>;
  callService?: ReturnType<typeof vi.fn>;
  supportsRadioStream?: boolean;
  states?: HaEntityStateMap;
  withPlayer?: boolean;
} = {}) {
  const playerStates: HaEntityStateMap = withPlayer
    ? {
        [TV]: {
          state: 'playing',
          rawAttributes: { friendly_name: 'Living Room TV', supported_features: 8320575, volume_level: 0.2 },
        },
        ...states,
      }
    : states;
  render(
    <I18nProvider>
      <RadioPlayerProvider
        connected
        callApi={callApi as unknown as ProviderProps['callApi']}
        callService={callService as unknown as ProviderProps['callService']}
        states={playerStates}
        entityRegistry={withPlayer ? [{ entityId: TV, platform: 'music_assistant' }] : []}
        deviceRegistry={[]}
        areas={[]}
        supportsRadioStream={supportsRadioStream}
      >
        <div className="cx-app" data-testid="app">
          <RadioSection />
          <RadioMiniPlayer />
        </div>
      </RadioPlayerProvider>
    </I18nProvider>,
  );
  return { callApi, callService };
}

const flush = () => act(async () => {
  await vi.advanceTimersByTimeAsync(0);
});
const calls = (callApi: ReturnType<typeof defaultApi>, type: string) =>
  callApi.mock.calls.filter(([message]) => message.type === type);
const station = (name: string) => at(screen.getAllByRole('button', { name }), 0);
const miniPlayer = () => within(screen.getByRole('region', { name: 'Radio now playing' }));

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  library = [
    { uri: 'library://radio/51', name: 'Radio ZU', favorite: false, logo: null },
    { uri: 'library://radio/53', name: 'Radio Guerilla', favorite: true, logo: null },
  ];
  handlers = {};
  audios = [];
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: {
      metadata: null,
      playbackState: 'none',
      setActionHandler: (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        handlers[action] = handler;
      },
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function play(this: HTMLMediaElement) {
    if (!audios.includes(this)) audios.push(this);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  URL.createObjectURL = vi.fn(() => 'blob:silence');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'mediaSession');
});

async function playOnDevice(name = 'Radio ZU') {
  fireEvent.click(station(name));
  await flush();
  act(() => {
    at(audios, 0).dispatchEvent(new Event('playing'));
  });
}

describe('radio on this device', () => {
  it('takes the station up again when the lock screen says play after pause', async () => {
    const { callApi } = renderRadio();
    await flush();
    await playOnDevice();
    expect(miniPlayer().getByText('Playing on This device')).toBeTruthy();

    act(() => handlers.pause?.({ action: 'pause' }));
    expect(miniPlayer().getByText('Paused')).toBeTruthy();
    expect(navigator.mediaSession.playbackState).toBe('paused');

    act(() => handlers.play?.({ action: 'play' }));
    await flush();
    expect(calls(callApi, 'auth/sign_path')).toHaveLength(2);
    expect(miniPlayer().getByText('Connecting…')).toBeTruthy();
    expect(navigator.mediaSession.playbackState).toBe('playing');
  });

  it('offers Retry, on the tile and in the mini player, once a station fails', async () => {
    const callApi = defaultApi({ 'auth/sign_path': () => null });
    renderRadio({ callApi });
    await flush();
    fireEvent.click(station('Radio ZU'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(calls(callApi, 'auth/sign_path')).toHaveLength(3);
    expect(miniPlayer().getByText('The station is not answering. Try again shortly.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Radio ZU, Retry' }));
    await flush();
    expect(calls(callApi, 'auth/sign_path')).toHaveLength(4);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    fireEvent.click(miniPlayer().getByRole('button', { name: 'Retry Radio ZU' }));
    await flush();
    expect(calls(callApi, 'auth/sign_path')).toHaveLength(7);
  });

  it('remembers the stations played and reserves room for the mini player', async () => {
    renderRadio();
    await flush();
    expect(screen.queryByText('Recently played')).toBeNull();
    await playOnDevice();
    expect(JSON.parse(window.localStorage.getItem('casaui.radio.recent.v1') ?? '[]')).toEqual(['library://radio/51']);
    expect(screen.getByText('Recently played')).toBeTruthy();
    expect(screen.getByTestId('app').style.getPropertyValue('--cx-radio-mini-height')).toBe('0px');

    fireEvent.click(miniPlayer().getByRole('button', { name: 'Stop the radio' }));
    expect(screen.queryByRole('region', { name: 'Radio now playing' })).toBeNull();
    expect(screen.getByTestId('app').style.getPropertyValue('--cx-radio-mini-height')).toBe('');
  });

  it('fades out and stops when the sleep timer runs out', async () => {
    renderRadio();
    await flush();
    await playOnDevice();
    const audio = at(audios, 0);

    fireEvent.click(miniPlayer().getByRole('button', { name: 'Sleep timer' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '15 min' }));
    expect(miniPlayer().getByRole('button', { name: 'Stops in 15 min' })).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15 * 60_000 - 15_000);
    });
    expect(audio.volume).toBeCloseTo(0.5, 1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(screen.queryByRole('region', { name: 'Radio now playing' })).toBeNull();
    expect(audio.volume).toBe(1);
  });
});

describe('radio shelf', () => {
  it('says why this device cannot play and plays on the player chosen next', async () => {
    const { callService } = renderRadio({ supportsRadioStream: false, withPlayer: true, states: {} });
    await flush();
    // The remembered target is this device, which cannot play here.
    fireEvent.click(screen.getByRole('button', { name: 'This device' }));
    expect(screen.getByText('Reload the Home Assistant page to play on this device.')).toBeTruthy();
    expect(screen.getByText('Choose a player above to listen.')).toBeTruthy();

    fireEvent.click(station('Radio ZU'));
    expect(screen.getByText('Choose where to play Radio ZU.')).toBeTruthy();
    const tv = screen.getByRole('button', { name: 'Living Room TV' });
    expect(document.activeElement).toBe(tv);

    fireEvent.click(tv);
    expect(callService).toHaveBeenCalledWith('music_assistant', 'play_media', {
      entity_id: TV,
      media_id: 'library://radio/51',
      media_type: 'radio',
    });
  });

  it('hints at an empty library, and retries a list that did not load', async () => {
    let answer: unknown = null;
    const callApi = defaultApi({ 'casaui/radio/stations': () => answer });
    renderRadio({ callApi });
    await flush();
    expect(screen.getByText('The Music Assistant stations are not available.')).toBeTruthy();
    // Asked again by itself after a second.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(calls(callApi, 'casaui/radio/stations')).toHaveLength(2);

    answer = { stations: [] };
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await flush();
    expect(
      screen.getByText('No radio stations yet. Add some to the Music Assistant library and they will show up here.'),
    ).toBeTruthy();
  });

  it('marks favourites and saves a new one in Music Assistant, or takes it back', async () => {
    let refuse = true;
    const callApi = defaultApi({
      'casaui/radio/favorite': (message) => {
        if (refuse) return null;
        library = library.map((entry) => (entry.uri === message.uri ? { ...entry, favorite: true } : entry));
        return { uri: message.uri, favorite: true };
      },
    });
    renderRadio({ callApi });
    await flush();
    expect(screen.getByRole('button', { name: 'Radio Guerilla, Favourite' })).toBeTruthy();
    await playOnDevice();

    fireEvent.click(miniPlayer().getByRole('button', { name: 'Add Radio ZU to favourites' }));
    await flush();
    expect(at(calls(callApi, 'casaui/radio/favorite'), 0)[0]).toEqual({
      type: 'casaui/radio/favorite',
      uri: 'library://radio/51',
      favorite: true,
    });
    expect(miniPlayer().getByText('Music Assistant did not save the favourite.')).toBeTruthy();
    expect(miniPlayer().getByRole('button', { name: 'Add Radio ZU to favourites' })).toBeTruthy();

    refuse = false;
    fireEvent.click(miniPlayer().getByRole('button', { name: 'Add Radio ZU to favourites' }));
    await flush();
    expect(miniPlayer().getByRole('button', { name: 'Remove Radio ZU from favourites' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Radio ZU, Favourite' }).length).toBeGreaterThan(0);
  });

  it('sets a player\'s volume when the slider is let go', async () => {
    const { callService } = renderRadio({ withPlayer: true });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Living Room TV' }));
    fireEvent.click(station('Radio ZU'));
    await flush();
    const slider = miniPlayer().getByRole('slider', { name: 'Volume' }) as HTMLInputElement;
    expect(slider.value).toBe('20');

    fireEvent.change(slider, { target: { value: '50' } });
    expect(callService).toHaveBeenCalledWith('media_player', 'volume_set', { entity_id: TV, volume_level: 0.5 });
    // The player has not reported the new level yet; the slider stays put.
    expect(slider.value).toBe('50');
  });
});
