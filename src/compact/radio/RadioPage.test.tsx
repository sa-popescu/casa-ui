import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { at } from '../../test/must';
import { RadioMiniPlayer } from './RadioMiniPlayer';
import { RadioPlayerProvider } from './RadioPlayerContext';
import RadioPage from './RadioPage';
import { RadioShelf } from './RadioShelf';

type ProviderProps = ComponentProps<typeof RadioPlayerProvider>;
type Message = Record<string, unknown>;
type Station = { uri: string; name: string; favorite: boolean; logo: null };

vi.mock('../shell/ShellActivity', () => ({ PageActivityButton: () => null }));

let library: Station[];

function api() {
  return vi.fn(async (message: Message) => {
    if (message.type === 'casaui/radio/stations') return { stations: library.map((station) => ({ ...station })) };
    if (message.type === 'auth/sign_path') return { path: `${String(message.path)}&authSig=x` };
    if (message.type === 'casaui/radio/favorite') {
      library = library.map((station) => (station.uri === message.uri ? { ...station, favorite: message.favorite === true } : station));
      return { uri: message.uri, favorite: message.favorite };
    }
    return null;
  });
}

function renderWithRadio(children: ReactNode, { supportsRadioStream = true } = {}) {
  const callApi = api();
  render(
    <I18nProvider>
      <RadioPlayerProvider
        connected
        callApi={callApi as unknown as ProviderProps['callApi']}
        callService={vi.fn(async () => true) as unknown as ProviderProps['callService']}
        states={{}}
        entityRegistry={[]}
        deviceRegistry={[]}
        areas={[]}
        supportsRadioStream={supportsRadioStream}
      >
        <div className="cx-app">{children}</div>
      </RadioPlayerProvider>
    </I18nProvider>,
  );
  return callApi;
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  library = [
    { uri: 'library://radio/51', name: 'Radio ZU', favorite: false, logo: null },
    { uri: 'library://radio/53', name: 'Radio Guerilla', favorite: true, logo: null },
    { uri: 'library://radio/47', name: 'Radio România Actualități', favorite: false, logo: null },
    { uri: 'library://radio/15', name: 'SomaFM: Groove Salad', favorite: false, logo: null },
  ];
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  URL.createObjectURL = vi.fn(() => 'blob:silence');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const shelf = (name: string) => screen.getByRole('group', { name });

describe('Radio page', () => {
  it('lists favourites first, then the other stations, each once', async () => {
    renderWithRadio(<RadioPage />);
    await flush();
    expect(screen.getByRole('heading', { level: 1, name: 'Media' })).toBeTruthy();
    expect(screen.getByText('4 stations')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Where to play' })).toBeTruthy();
    expect(within(shelf('Favourites')).getByRole('button', { name: 'Radio Guerilla, Favourite' })).toBeTruthy();
    expect(within(shelf('My stations')).queryByRole('button', { name: 'Radio Guerilla, Favourite' })).toBeNull();
    expect(within(shelf('SomaFM')).getByRole('button', { name: 'Groove Salad' })).toBeTruthy();
  });

  it('searches the stations without accents or case', async () => {
    renderWithRadio(<RadioPage />);
    await flush();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search stations' }), { target: { value: 'romania' } });
    const results = shelf('Results');
    expect(within(results).getByRole('button', { name: 'Radio România Actualități' })).toBeTruthy();
    expect(within(results).queryByRole('button', { name: 'Radio ZU' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Favourites' })).toBeNull();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search stations' }), { target: { value: 'xyz' } });
    expect(screen.getByText('No station matches “xyz”.')).toBeTruthy();
  });

  it('gives every station its own favourite button', async () => {
    const callApi = renderWithRadio(<RadioPage />);
    await flush();
    fireEvent.click(within(shelf('My stations')).getByRole('button', { name: 'Add Radio ZU to favourites' }));
    await flush();
    expect(callApi.mock.calls.map(([message]) => message).filter((message) => message.type === 'casaui/radio/favorite')).toEqual([
      { type: 'casaui/radio/favorite', uri: 'library://radio/51', favorite: true },
    ]);
    const favourites = shelf('Favourites');
    expect(within(favourites).getByRole('button', { name: 'Remove Radio ZU from favourites' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the playing station at its top, with the sleep timer opening downwards', async () => {
    renderWithRadio(
      <>
        <RadioPage />
        <RadioMiniPlayer hidden />
      </>,
    );
    await flush();
    fireEvent.click(within(shelf('My stations')).getByRole('button', { name: 'Radio ZU' }));
    await flush();
    const players = screen.getAllByRole('region', { name: 'Radio now playing' });
    // Only the page's own player: the floating one is hidden here.
    expect(players).toHaveLength(1);
    expect(at(players, 0).className).toContain('cx-radio-mini--inline');
    fireEvent.click(within(at(players, 0)).getByRole('button', { name: 'Sleep timer' }));
    expect(screen.getByRole('menu', { name: 'Sleep timer' }).getAttribute('data-placement')).toBe('below');
  });
});

describe('Radio shelf on Media', () => {
  it('plays a station and leads to the Radio page', async () => {
    const onOpenPage = vi.fn();
    const callApi = renderWithRadio(<RadioShelf onOpenPage={onOpenPage} />);
    await flush();
    expect(screen.getByText('Plays on this device')).toBeTruthy();
    // The favourite comes first when nothing was played yet.
    const tiles = screen.getAllByRole('button').filter((button) => button.className === 'cx-station');
    expect(at(tiles, 0).getAttribute('aria-label')).toBe('Radio Guerilla, Favourite');

    fireEvent.click(screen.getByRole('button', { name: 'Radio ZU' }));
    await flush();
    expect(callApi.mock.calls.some(([message]) => message.type === 'auth/sign_path')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'All stations' }));
    expect(onOpenPage).toHaveBeenCalledTimes(1);
  });

  it('sends a station with nowhere to play to the Radio page instead', async () => {
    const onOpenPage = vi.fn();
    const callApi = renderWithRadio(<RadioShelf onOpenPage={onOpenPage} />, { supportsRadioStream: false });
    await flush();
    expect(screen.getByText('Choose where to listen on the Radio page.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Radio ZU' }));
    expect(onOpenPage).toHaveBeenCalledTimes(1);
    expect(callApi.mock.calls.some(([message]) => message.type === 'auth/sign_path')).toBe(false);
  });
});
