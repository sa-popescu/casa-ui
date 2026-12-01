import { describe, expect, it, vi } from 'vitest';
import { at } from '../test/must';
import {
  CLIENT_LOG_QUEUE_KEY,
  createClientLogCollector,
  type ClientLogEnvironment,
  type ClientLogTransport,
} from './clientLogCollector';
import { sampleClientLogReport } from './clientLogProtocol.fixture';
import type { ClientLogReport } from './clientLogProtocol';

const START = Date.parse('2026-09-30T08:00:00.000Z');
const TABLET_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  failWrites = false;
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException('quota', 'QuotaExceededError');
    this.items.set(key, value);
  }
}

/** A collector on a hand-driven clock, with its timers and storage in view. */
function setup(overrides: Partial<ClientLogEnvironment> = {}, storage = new MemoryStorage()) {
  let now = START;
  let nextTimer = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const environment: ClientLogEnvironment = {
    now: () => now,
    storage: () => storage,
    setTimer: (callback, delayMs) => {
      const id = nextTimer++;
      timers.set(id, { at: now + delayMs, callback });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id as number);
    },
    version: () => '0.1.0-beta.29',
    userAgent: () => TABLET_UA,
    fallbackRoute: () => '/casaui_static/index.html',
    deviceLabel: () => null,
    ...overrides,
  };
  const collector = createClientLogCollector(environment);
  const settle = async () => {
    for (let index = 0; index < 10; index += 1) await Promise.resolve();
  };
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = Math.max(now, due[1].at);
      due[1].callback();
      await settle();
    }
    now = target;
    await settle();
  };
  const queued = () => {
    const raw = storage.getItem(CLIENT_LOG_QUEUE_KEY);
    return raw ? (JSON.parse(raw).reports as ClientLogReport[]) : [];
  };
  return { collector, storage, advance, queued, setNow: (value: number) => (now = value), timers };
}

function recordingTransport() {
  const calls: ClientLogReport[][] = [];
  const send = vi.fn<ClientLogTransport>(async (reports) => {
    calls.push(reports.map((report) => ({ ...report })));
    return { accepted: reports.length, rejected: 0, throttled: 0 };
  });
  return { calls, send };
}

const boom = (message = 'TypeError: boom', frame = 'at render (/casaui_static/assets/index-B8xKq2mZ.js:12:345)') => ({
  kind: 'crash' as const,
  message,
  stack: `${frame}\nat next (/casaui_static/assets/index-B8xKq2mZ.js:1:1)`,
});

describe('client log collector', () => {
  it('turns repeats of one problem into one report with a count', async () => {
    const { collector, advance } = setup();
    collector.report(boom());
    await advance(2000);
    collector.report(boom());
    collector.report(boom());
    const [report] = collector.snapshot().pending;
    expect(collector.snapshot().pending).toHaveLength(1);
    expect(report).toMatchObject({
      level: 'error',
      kind: 'crash',
      count: 3,
      first_seen: '2026-09-30T08:00:00.000Z',
      last_seen: '2026-09-30T08:00:02.000Z',
      version: '0.1.0-beta.29',
      route: '/casaui_static/index.html',
      user_agent: 'Chrome 131 / Android 14',
      device: null,
    });
  });

  it('keeps problems apart by kind, message and first frame', () => {
    const { collector } = setup();
    collector.report(boom());
    collector.report(boom('TypeError: other'));
    collector.report(boom('TypeError: boom', 'at elsewhere (/b.js:1:1)'));
    collector.report({ ...boom(), kind: 'unhandled' });
    expect(collector.snapshot().pending).toHaveLength(4);
  });

  it('redacts what it keeps and uses the route it was given', () => {
    const { collector } = setup({ deviceLabel: () => 'Tabletă bucătărie' });
    collector.setRoute('/settings/devices/4f1c2b3a9d8e7f6a5b4c3d2e1f0a9b8c?token=abc');
    collector.report({
      kind: 'unhandled',
      message: 'fetch https://home.duckdns.org/auth/token?code=secret failed: token=abc',
      stack: 'at load (https://home.duckdns.org/casaui_static/assets/a.js:1:2)',
    });
    const report = at(collector.snapshot().pending, 0);
    expect(report.message).toBe('fetch /auth/token failed: token=[redacted]');
    expect(report.stack).toBe('at load (/casaui_static/assets/a.js:1:2)');
    expect(report.route).toBe('/settings/devices/:id');
    expect(report.device).toBe('Tabletă bucătărie');
    expect(JSON.stringify(report)).not.toMatch(/duckdns|secret|abc/);
  });

  it('writes a new problem to storage at once, so a reload right after keeps it', () => {
    const { collector, queued } = setup();
    collector.report(boom());
    expect(queued()).toHaveLength(1);
  });

  it('waits for a connection, then sends one batch and clears the queue', async () => {
    const { collector, advance, queued } = setup();
    const transport = recordingTransport();
    collector.report(boom());
    collector.report(boom('TypeError: second'));
    await advance(15_000);
    expect(transport.send).not.toHaveBeenCalled();
    expect(queued()).toHaveLength(2);

    collector.registerTransport('bridge', transport.send);
    await advance(2_000);
    expect(transport.send).not.toHaveBeenCalled();
    await advance(1_000);
    expect(transport.calls).toHaveLength(1);
    expect(at(transport.calls, 0).map((report) => report.message)).toEqual(['TypeError: boom', 'TypeError: second']);
    expect(queued()).toEqual([]);
  });

  it('batches about ten seconds after a new problem, at most twenty per call', async () => {
    const { collector, advance } = setup();
    const transport = recordingTransport();
    collector.registerTransport('websocket', transport.send);
    for (let index = 0; index < 25; index += 1) collector.report(boom(`Error: number ${index}`));
    await advance(9_000);
    expect(transport.send).not.toHaveBeenCalled();
    await advance(1_000);
    expect(transport.calls.map((call) => call.length)).toEqual([20]);
    await advance(3_000);
    expect(transport.calls.map((call) => call.length)).toEqual([20, 5]);
  });

  it('sends the same problem again at most every five minutes, with what it added meanwhile', async () => {
    const { collector, advance } = setup();
    const transport = recordingTransport();
    collector.registerTransport('bridge', transport.send);
    collector.report(boom());
    await advance(10_000);
    expect(transport.calls).toHaveLength(1);
    for (let index = 0; index < 4; index += 1) {
      collector.report(boom());
      await advance(30_000);
    }
    expect(transport.calls).toHaveLength(1);
    await advance(5 * 60_000);
    expect(transport.calls).toHaveLength(2);
    expect(at(at(transport.calls, 1), 0).count).toBe(4);
  });

  it('prefers the panel bridge when both connections are up', async () => {
    const { collector, advance } = setup();
    const websocket = recordingTransport();
    const bridge = recordingTransport();
    collector.registerTransport('bridge', bridge.send);
    const unregister = collector.registerTransport('websocket', websocket.send);
    collector.report(boom());
    await advance(10_000);
    expect(bridge.send).toHaveBeenCalledTimes(1);
    expect(websocket.send).not.toHaveBeenCalled();
    unregister();
  });

  it('stops for this page life when the command is unknown, keeping the queue', async () => {
    const { collector, advance, queued } = setup();
    const send = vi.fn<ClientLogTransport>().mockRejectedValue({ code: 'unknown_command', message: 'Unknown command.' });
    collector.registerTransport('websocket', send);
    collector.report(boom());
    await advance(10_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(collector.snapshot().disabled).toBe(true);
    expect(queued()).toHaveLength(1);
    collector.report(boom('TypeError: later'));
    collector.noteCommandFailure({ domain: 'light', service: 'turn_on', reason: 'service_error' });
    await advance(20 * 60_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(collector.snapshot().pending).toHaveLength(1);
  });

  it('stops too when an older panel refuses the message', async () => {
    const { collector, advance } = setup();
    const send = vi.fn<ClientLogTransport>().mockRejectedValue(new Error('call-api message not allowed.'));
    collector.registerTransport('bridge', send);
    collector.report(boom());
    await advance(10_000);
    expect(collector.snapshot().disabled).toBe(true);
  });

  it('retries later after an outage, without losing the counts', async () => {
    const { collector, advance } = setup();
    const outcomes = [new Error('The request timed out.')];
    const calls: ClientLogReport[][] = [];
    const send = vi.fn<ClientLogTransport>(async (reports) => {
      calls.push(reports.map((report) => ({ ...report })));
      const failure = outcomes.shift();
      if (failure) throw failure;
      return {};
    });
    collector.registerTransport('bridge', send);
    collector.report(boom());
    await advance(10_000);
    expect(send).toHaveBeenCalledTimes(1);
    collector.report(boom());
    expect(at(collector.snapshot().pending, 0).count).toBe(2);
    await advance(29_000);
    expect(send).toHaveBeenCalledTimes(1);
    await advance(1_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(at(at(calls, 1), 0).count).toBe(2);
    expect(collector.snapshot().disabled).toBe(false);
  });

  it('keeps what arrives during a send for the next call', async () => {
    const { collector, advance } = setup();
    let release: () => void = () => undefined;
    const calls: ClientLogReport[][] = [];
    const send = vi.fn<ClientLogTransport>((reports) => {
      calls.push(reports);
      return new Promise((resolve) => {
        release = () => resolve({});
      });
    });
    collector.registerTransport('bridge', send);
    collector.report(boom());
    await advance(10_000);
    collector.report(boom('TypeError: during'));
    await advance(15_000);
    expect(send).toHaveBeenCalledTimes(1);
    release();
    await advance(0);
    await advance(3_000);
    expect(calls.map((call) => call.map((report) => report.message))).toEqual([['TypeError: boom'], ['TypeError: during']]);
  });

  it('restores a recent, valid queue from the previous page life and drops the rest', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      CLIENT_LOG_QUEUE_KEY,
      JSON.stringify({
        version: 1,
        reports: [
          sampleClientLogReport({ last_seen: '2026-09-30T07:00:00.000Z', first_seen: '2026-09-30T06:00:00.000Z' }),
          sampleClientLogReport({ message: 'Error: stale', first_seen: '2026-09-28T07:00:00.000Z', last_seen: '2026-09-28T07:00:00.000Z' }),
          { ...sampleClientLogReport({ message: 'Error: tampered' }), states: { 'lock.front': 'unlocked' } },
        ],
      }),
    );
    const { collector, queued } = setup({}, storage);
    collector.restore();
    expect(collector.snapshot().pending.map((report) => report.message)).toEqual([
      'TypeError: Cannot read properties of undefined',
    ]);
    expect(queued()).toHaveLength(1);

    storage.setItem(CLIENT_LOG_QUEUE_KEY, '{not json');
    const second = setup({}, storage);
    second.collector.restore();
    expect(second.collector.snapshot().pending).toEqual([]);
    expect(storage.getItem(CLIENT_LOG_QUEUE_KEY)).toBeNull();
  });

  it('reports the same command failing three times in ten minutes, then counts on', () => {
    const { collector } = setup();
    const fail = (reason = 'confirmation_timeout') => collector.noteCommandFailure({ domain: 'light', service: 'turn_on', reason });
    fail();
    fail();
    expect(collector.snapshot().pending).toEqual([]);
    fail();
    fail();
    expect(collector.snapshot().pending).toEqual([
      expect.objectContaining({
        kind: 'command',
        level: 'warning',
        message: 'Repeated command failures: light.turn_on (confirmation_timeout)',
        count: 4,
        stack: null,
      }),
    ]);
    fail('superseded');
    fail('cancelled');
    fail('connection_lost');
    collector.noteCommandFailure({ domain: 'light; drop', service: 'turn_on', reason: 'service_error' });
    expect(collector.snapshot().pending).toHaveLength(1);
  });

  it('forgets command failures older than ten minutes', async () => {
    const { collector, advance } = setup();
    const fail = () => collector.noteCommandFailure({ domain: 'cover', service: 'open_cover', reason: 'service_rejected' });
    fail();
    fail();
    await advance(11 * 60_000);
    fail();
    expect(collector.snapshot().pending).toEqual([]);
  });

  it('reports a connection that keeps dropping, not a single drop', () => {
    const { collector } = setup();
    const cycle = () => {
      collector.noteConnectionStatus('bridge', 'connected');
      collector.noteConnectionStatus('bridge', 'reconnecting');
      collector.noteConnectionStatus('bridge', 'offline');
    };
    cycle();
    cycle();
    expect(collector.snapshot().pending).toEqual([]);
    cycle();
    expect(collector.snapshot().pending).toEqual([
      expect.objectContaining({
        kind: 'bridge',
        level: 'warning',
        message: 'The connection to Home Assistant keeps dropping (panel bridge)',
        count: 3,
      }),
    ]);
    collector.noteConnectionStatus('websocket', 'connected');
    collector.noteConnectionStatus('websocket', 'disconnected_by_user');
    collector.noteConnectionStatus('websocket', 'connected');
    collector.noteConnectionStatus('websocket', 'reauth_required');
    expect(collector.snapshot().pending).toHaveLength(1);
  });

  it('does not count drops while the page is in the background or just back', () => {
    let away = true;
    const { collector } = setup({ pageAway: () => away });
    const cycle = () => {
      collector.noteConnectionStatus('bridge', 'connected');
      collector.noteConnectionStatus('bridge', 'reconnecting');
    };
    cycle();
    cycle();
    cycle();
    cycle();
    expect(collector.snapshot().pending).toEqual([]);
    away = false;
    cycle();
    cycle();
    cycle();
    expect(collector.snapshot().pending).toHaveLength(1);
  });

  it('holds at most forty problems and never throws, even without storage', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const { collector } = setup({}, storage);
    for (let index = 0; index < 45; index += 1) {
      expect(() => collector.report(boom(`Error: ${index}`))).not.toThrow();
    }
    expect(collector.snapshot().pending).toHaveLength(40);
    expect(collector.snapshot().dropped).toBe(5);

    const broken = setup({
      userAgent: () => {
        throw new Error('navigator is gone');
      },
    });
    expect(() => broken.collector.report(boom())).not.toThrow();
    expect(broken.collector.snapshot().pending).toEqual([]);
  });

  it('stops taking new problems after two hundred, but keeps counting known ones', async () => {
    const { collector, advance } = setup();
    const transport = recordingTransport();
    collector.registerTransport('bridge', transport.send);
    for (let index = 0; index < 200; index += 1) {
      collector.report(boom(`Error: ${index}`));
      if (index % 20 === 19) await advance(10_000);
    }
    expect(transport.calls.flat()).toHaveLength(200);
    collector.report(boom('Error: one too many'));
    expect(collector.snapshot().pending).toEqual([]);
    collector.report(boom('Error: 0'));
    expect(collector.snapshot().pending.map((report) => report.message)).toEqual(['Error: 0']);
  });

  it('keeps every report within the integration\'s limits', () => {
    const { collector } = setup({ deviceLabel: () => 'd'.repeat(80) });
    collector.report({
      kind: 'render',
      message: 'ș'.repeat(900),
      stack: Array.from({ length: 80 }, (_, index) => `at frame${index} (${'/x'.repeat(60)}.js:${index}:1)`).join('\n'),
    });
    const report = at(collector.snapshot().pending, 0);
    expect(report.message.length).toBeLessThanOrEqual(500);
    expect(report.device?.length).toBeLessThanOrEqual(60);
    expect(new TextEncoder().encode(JSON.stringify(report)).length).toBeLessThanOrEqual(4096);
  });
});
