// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { RadioPlayerProvider } from './RadioPlayerContext';
import RadioPage from './RadioPage';

type ProviderProps = ComponentProps<typeof RadioPlayerProvider>;

vi.mock('../shell/ShellActivity', () => ({ PageActivityButton: () => null }));

// Whether this browser is a Music Assistant player, as the device agent says it.
const own = vi.hoisted(() => ({ player: null as string | null }));
vi.mock('../devices/useThisDevicePlayer', () => ({
  useThisDevicePlayer: () => ({ offered: true, player: own.player, settingUp: false, choose: () => undefined }),
}));

const STATION = { uri: 'library://radio/51', name: 'Radio ZU', favorite: false, logo: null };

function renderRadio() {
  const callService = vi.fn(async () => true);
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    if (message.type === 'casaui/radio/stations') return { stations: [STATION] };
    if (message.type === 'auth/sign_path') return { path: `${String(message.path)}&authSig=x` };
    return null;
  });
  render(
    <I18nProvider>
      <RadioPlayerProvider
        connected
        callApi={callApi as unknown as ProviderProps['callApi']}
        callService={callService as unknown as ProviderProps['callService']}
        states={{
          'media_player.this_tablet': { state: 'idle', rawAttributes: { friendly_name: 'Casa UI Tablet' } },
          'media_player.kitchen': { state: 'idle', rawAttributes: { friendly_name: 'Kitchen' } },
        }}
        entityRegistry={[
          { entityId: 'media_player.this_tablet', platform: 'music_assistant' },
          { entityId: 'media_player.kitchen', platform: 'music_assistant' },
        ]}
        deviceRegistry={[]}
        areas={[]}
        supportsRadioStream
      >
        <div className="cx-app">
          <RadioPage />
        </div>
      </RadioPlayerProvider>
    </I18nProvider>,
  );
  return { callService };
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  own.player = null;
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

const targets = () => within(screen.getByRole('group', { name: 'Where to play' }));

describe('this device on the Radio page', () => {
  it('is one entry, and plays through its Music Assistant player when the device is one', async () => {
    own.player = 'media_player.this_tablet';
    const { callService } = renderRadio();
    await flush();

    // Its player is not listed a second time under its own name.
    expect(targets().getAllByRole('button').map((button) => button.textContent)).toEqual(['This device', 'Kitchen']);
    // "This device", remembered from before it was a player, now means that player.
    expect(targets().getByRole('button', { name: 'This device' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Radio ZU' }));
    await flush();
    expect(callService).toHaveBeenCalledWith(
      'music_assistant',
      'play_media',
      expect.objectContaining({ entity_id: 'media_player.this_tablet' }),
    );
    // The page's own sound is not used: every other device can see what plays.
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it('plays through the page itself on a device that is no player, with every player listed', async () => {
    const { callService } = renderRadio();
    await flush();

    expect(targets().getAllByRole('button').map((button) => button.textContent)).toEqual(['This device', 'Casa UI Tablet', 'Kitchen']);
    fireEvent.click(screen.getByRole('button', { name: 'Radio ZU' }));
    await flush();
    expect(callService).not.toHaveBeenCalledWith('music_assistant', 'play_media', expect.anything());
  });
});
