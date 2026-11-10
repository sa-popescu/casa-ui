// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEVICE_NOTE_TYPE,
  DEVICE_POLL_TYPE,
  DEVICE_REGISTER_TYPE,
  DEVICE_SEEN_TYPE,
  DEVICE_STATE_TYPE,
} from '../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { DeviceAgentProvider, useDeviceAgent } from './DeviceAgent';
import { noteRecoveryReload } from './connectionRecovery';
import { readDeviceIdentity, storeDeviceIdentity } from './deviceIdentity';
import { playMessageChime } from './messageChime';

// The chime is Web Audio, which jsdom does not have: what matters is whether it is asked for.
vi.mock('./messageChime', () => ({ playMessageChime: vi.fn(async () => true) }));

const ID = '0123456789abcdef0123456789abcdef';
// The Music Assistant player that plays on this device.
const PLAYER = 'media_player.tablet_music';
// What the parent page of release 1.7.1 lets through of a state, written out
// here as that release has it.
const RELEASED_KEYS = [
  'app', 'audio', 'battery', 'camera', 'charging', 'duration', 'muted', 'page',
  'playback', 'position', 'screen', 'version', 'visible', 'volume',
];
const ALL_KEYS = [...RELEASED_KEYS, 'dim', 'locked', 'recovery'].sort();
const REFUSED = 'call-api message not allowed.';
// Where the agent notes, for the next page load, that music plays here.
const RESUME_KEY = 'casaui.device.resume';
// More requests than any test here sends.
const MAX_REQUESTS = 20;

const olderParent = (keys: string[]) => keys.every((key) => RELEASED_KEYS.includes(key));
const currentParent = () => true;
const refusingParent = () => false;

type FakeHomeOptions = {
  registers?: boolean;
  // How the first poll to reach Home Assistant fails, where one should.
  pollError?: Error;
  // What the first answered poll brings for the device to do.
  commands?: Array<Record<string, unknown>>;
};

/**
 * Home Assistant behind a parent page, as the agent meets it: `accepts` is
 * the parent page deciding on the keys of a state. The first poll it lets
 * through is answered and every later one waits, as a real one does: the
 * agent asks again for as long as it runs.
 */
function fakeHome(accepts: (keys: string[]) => boolean, { registers = true, pollError, commands = [] }: FakeHomeOptions = {}) {
  const sent: Array<Record<string, unknown>> = [];
  let answered = false;
  let failure = pollError;
  const callApi: DashboardHaApiCaller = (message) => {
    sent.push(message);
    // An agent that asks again without end at every refusal lets no timer
    // run, so the test would hang. It is left waiting instead, and the test
    // fails on what was sent.
    if (sent.length > MAX_REQUESTS) return new Promise<never>(() => undefined);
    if (message.type === DEVICE_REGISTER_TYPE) {
      if (!registers) return Promise.reject(new Error(REFUSED));
      return Promise.resolve({ device_id: ID, name: 'Tablet', music_player: PLAYER });
    }
    // "Seen" and the note of a recovery carry no state.
    if (message.type === DEVICE_SEEN_TYPE || message.type === DEVICE_NOTE_TYPE) return Promise.resolve({ device_id: ID });
    if (!accepts(Object.keys(message.state as Record<string, unknown>))) return Promise.reject(new Error(REFUSED));
    if (message.type !== DEVICE_POLL_TYPE) return Promise.resolve(null);
    if (failure) {
      const error = failure;
      failure = undefined;
      return Promise.reject(error);
    }
    if (answered) return new Promise<never>(() => undefined);
    answered = true;
    return Promise.resolve({ commands });
  };
  // The keys of every state sent with requests of one type, in order.
  const keys = (type: string) =>
    sent.filter((message) => message.type === type).map((message) => Object.keys(message.state as Record<string, unknown>).sort());
  return {
    callApi,
    registrations: () => sent.filter((message) => message.type === DEVICE_REGISTER_TYPE).length,
    polls: () => keys(DEVICE_POLL_TYPE),
    reports: () => keys(DEVICE_STATE_TYPE),
    // Every request of one type, as sent.
    sentOf: (type: string) => sent.filter((message) => message.type === type),
  };
}

function Availability() {
  const agent = useDeviceAgent();
  return <output data-testid="available">{String(agent?.available)}</output>;
}

const callService = vi.fn(async () => true);
const onNavigate = () => undefined;

function agent(callApi: DashboardHaApiCaller, connected = true) {
  return (
    <DeviceAgentProvider connected={connected} callApi={callApi} callService={callService} page="/home" onNavigate={onNavigate}>
      <Availability />
    </DeviceAgentProvider>
  );
}

// Lets the requests under way be answered, and `ms` of the agent's timers pass.
async function pass(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

// Something changes on the device, and it says so once the change settles.
async function reportChange() {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await pass(1_000);
}

const available = () => screen.getByTestId('available').textContent;

beforeEach(() => {
  vi.useFakeTimers();
  callService.mockClear();
  vi.mocked(playMessageChime).mockClear();
  storeDeviceIdentity({ id: ID, name: 'Tablet', enabled: true, camera: false, cameraNotice: true, recovery: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('DeviceAgentProvider', () => {
  it('goes on with the keys an older parent page knows, in polls and reports alike', async () => {
    const home = fakeHome(olderParent);
    render(agent(home.callApi));
    // No timer runs here: the second poll follows the refused one at once.
    await pass();

    // The first poll is refused, the next is answered, the third one waits.
    expect(home.polls()).toEqual([ALL_KEYS, RELEASED_KEYS, RELEASED_KEYS]);
    expect(available()).toBe('true');

    await reportChange();
    expect(home.reports()).toEqual([RELEASED_KEYS]);
    expect(home.polls()).toHaveLength(3);
    expect(available()).toBe('true');
    // No music played here before this page load, so none is asked for.
    expect(callService).not.toHaveBeenCalled();
  });

  it('asks again for the music that played before the reload, once that page takes its state', async () => {
    window.sessionStorage.setItem(RESUME_KEY, String(Date.now()));
    const home = fakeHome(olderParent);
    render(agent(home.callApi));
    await pass();

    // The state sent ahead of the music is refused like the first poll, and
    // goes again with the keys that page knows.
    expect(home.reports()).toEqual([ALL_KEYS, RELEASED_KEYS]);
    expect(callService.mock.calls).toEqual([['media_player', 'media_play', { entity_id: PLAYER }]]);
    expect(home.polls()).toEqual([ALL_KEYS, RELEASED_KEYS, RELEASED_KEYS]);
  });

  it('keeps to those keys when it registers again in the same page load', async () => {
    const home = fakeHome(olderParent);
    const view = render(agent(home.callApi));
    await pass();

    view.rerender(agent(home.callApi, false));
    view.rerender(agent(home.callApi));
    await pass();

    expect(home.registrations()).toBe(2);
    // Nothing is refused a second time.
    expect(home.polls()).toEqual([ALL_KEYS, RELEASED_KEYS, RELEASED_KEYS, RELEASED_KEYS]);
    expect(available()).toBe('true');
  });

  it('stops being a device when those keys are refused too', async () => {
    const home = fakeHome(refusingParent);
    render(agent(home.callApi));
    await pass();

    expect(home.polls()).toEqual([ALL_KEYS, RELEASED_KEYS]);
    expect(available()).toBe('false');

    await pass(10 * 60_000);
    expect(home.polls()).toHaveLength(2);
    expect(home.registrations()).toBe(1);
  });

  it('stops at a refused registration, without a poll', async () => {
    const home = fakeHome(currentParent, { registers: false });
    render(agent(home.callApi));
    await pass();

    expect(available()).toBe('false');
    await pass(10 * 60_000);
    expect(home.registrations()).toBe(1);
    expect(home.polls()).toEqual([]);
  });

  it('says everything under a parent page that takes it', async () => {
    const home = fakeHome(currentParent);
    render(agent(home.callApi));
    await pass();

    // One answered, one waiting, both with the dark layer and the touch lock.
    expect(home.polls()).toEqual([ALL_KEYS, ALL_KEYS]);
    await reportChange();
    expect(home.reports()).toEqual([ALL_KEYS]);
    expect(available()).toBe('true');
  });

  it('still says everything after a poll that failed for another reason', async () => {
    const home = fakeHome(currentParent, { pollError: new Error('This device is not registered.') });
    render(agent(home.callApi));
    await pass();

    // This is no refusal of the state: the agent waits, then asks as before.
    expect(home.polls()).toEqual([ALL_KEYS]);

    await pass(2_000);
    expect(home.registrations()).toBe(2);
    expect(home.polls()).toEqual([ALL_KEYS, ALL_KEYS, ALL_KEYS]);
    expect(available()).toBe('true');
  });

  it('asks for the music once under a parent page that takes its state', async () => {
    window.sessionStorage.setItem(RESUME_KEY, String(Date.now()));
    const home = fakeHome(currentParent);
    render(agent(home.callApi));
    await pass();

    expect(home.reports()).toEqual([ALL_KEYS]);
    expect(callService.mock.calls).toEqual([['media_player', 'media_play', { entity_id: PLAYER }]]);
  });

  it('starts the sound at the first touch when the browser wanted one', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('The page was not touched yet.', 'NotAllowedError'))
      .mockResolvedValue(undefined);
    // jsdom has no player: the agent pauses its sound when the page goes.
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const home = fakeHome(currentParent, { commands: [{ command: 'play', url: '/api/casaui/device/stream/abc' }] });
    render(agent(home.callApi));
    await pass();
    expect(play).toHaveBeenCalledTimes(1);

    // A touch anywhere, the screensaver included: no need to find the notice.
    act(() => {
      window.dispatchEvent(new Event('pointerup'));
    });
    await pass();
    expect(play).toHaveBeenCalledTimes(2);

    // Once is enough: later touches start nothing.
    act(() => {
      window.dispatchEvent(new Event('pointerup'));
    });
    await pass();
    expect(play).toHaveBeenCalledTimes(2);
    cleanup();
    play.mockRestore();
    pause.mockRestore();
  });

  it('waits for no touch any more once the agent is gone', async () => {
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('The page was not touched yet.', 'NotAllowedError'))
      .mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const home = fakeHome(currentParent, { commands: [{ command: 'play', url: '/api/casaui/device/stream/abc' }] });
    render(agent(home.callApi));
    await pass();
    expect(play).toHaveBeenCalledTimes(1);

    cleanup();
    act(() => {
      window.dispatchEvent(new Event('pointerup'));
    });
    await pass();
    expect(play).toHaveBeenCalledTimes(1);
    play.mockRestore();
    pause.mockRestore();
  });

  it('reports nothing after it is gone, not even the pause of its own sound', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    // The browser says "paused" a moment after the sound was stopped.
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      window.setTimeout(() => this.dispatchEvent(new Event('pause')), 0);
    });
    const home = fakeHome(currentParent, { commands: [{ command: 'play', url: '/api/casaui/device/stream/abc' }] });
    render(agent(home.callApi));
    await pass(1_000);
    const before = home.reports().length;

    cleanup();
    await pass(5_000);
    expect(home.reports().length).toBe(before);
    play.mockRestore();
    pause.mockRestore();
  });

  // A message is drawn over every page, where the baby monitor and the
  // screensaver cannot cover it, and not among the page's toasts.
  it('shows a message over the page and takes it away by itself', async () => {
    const home = fakeHome(currentParent, { commands: [{ command: 'message', text: 'Masa e gata', from: 'Sam' }] });
    render(agent(home.callApi));
    await pass();

    expect(screen.getByTestId('device-message').textContent).toContain('Masa e gata');
    expect(screen.getByTestId('device-message').textContent).toContain('Sam');

    await pass(11_000);
    expect(screen.queryByTestId('device-message')).not.toBeNull();
    await pass(2_000);
    expect(screen.queryByTestId('device-message')).toBeNull();
  });

  it('keeps a message sent to stay until someone closes it', async () => {
    const home = fakeHome(currentParent, { commands: [{ command: 'message', text: 'Sună-mă', from: null, keep: true }] });
    render(agent(home.callApi));
    await pass();

    await pass(10 * 60_000);
    expect(screen.getByTestId('device-message').textContent).toContain('Sună-mă');

    act(() => {
      screen.getByRole('button').click();
    });
    expect(screen.queryByTestId('device-message')).toBeNull();
  });
});

describe('DeviceAgentProvider, messages and recovery from afar', () => {
  const MESSAGE_ID = '0123456789abcdef';

  it('offers Seen on a message that has an id, and tells Home Assistant once it is tapped', async () => {
    const home = fakeHome(currentParent, {
      commands: [{ command: 'message', text: 'Masa e gata', from: 'Andrei', keep: true, id: MESSAGE_ID }],
    });
    render(agent(home.callApi));
    await pass();

    act(() => {
      screen.getByTestId('device-message-seen').click();
    });
    await pass();

    expect(home.sentOf(DEVICE_SEEN_TYPE)).toEqual([{ type: DEVICE_SEEN_TYPE, device_id: ID, message_id: MESSAGE_ID }]);
    expect(screen.queryByTestId('device-message')).toBeNull();
  });

  it('rings only for a message sent with a chime', async () => {
    const home = fakeHome(currentParent, {
      commands: [
        { command: 'message', text: 'Quietly', from: null },
        { command: 'message', text: 'Masa e gata', from: 'Andrei', chime: true, id: MESSAGE_ID },
      ],
    });
    render(agent(home.callApi));
    await pass();

    expect(playMessageChime).toHaveBeenCalledTimes(1);
  });

  it('turns its recovery off when asked from another screen, and says so in its next report', async () => {
    const home = fakeHome(currentParent, { commands: [{ command: 'recovery', enabled: false }] });
    render(agent(home.callApi));
    await pass(1_000);

    expect(readDeviceIdentity().recovery).toBe(false);
    const last = home.sentOf(DEVICE_STATE_TYPE).at(-1);
    expect((last?.state as Record<string, unknown> | undefined)?.recovery).toBe(false);
  });

  it('tells Home Assistant once that it came back by reloading itself, with how long it was away', async () => {
    noteRecoveryReload(Date.now() - 3_000, 320_400);
    const first = fakeHome(currentParent);
    render(agent(first.callApi));
    await pass();
    cleanup();
    const second = fakeHome(currentParent);
    render(agent(second.callApi));
    await pass();

    expect(first.sentOf(DEVICE_NOTE_TYPE)).toEqual([
      { type: DEVICE_NOTE_TYPE, device_id: ID, event: 'recovered', offline_seconds: 320 },
    ]);
    expect(second.sentOf(DEVICE_NOTE_TYPE)).toEqual([]);
  });
});
