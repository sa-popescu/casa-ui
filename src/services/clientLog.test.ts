import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { at } from '../test/must';
import { CLIENT_LOG_QUEUE_KEY } from './clientLogCollector';
import type { ClientLogReport } from './clientLogProtocol';

// A fresh page for every test: the module keeps one collector per page.
async function loadClientLog() {
  vi.resetModules();
  return import('./clientLog');
}

function queued(): ClientLogReport[] {
  const raw = window.localStorage.getItem(CLIENT_LOG_QUEUE_KEY);
  return raw ? JSON.parse(raw).reports : [];
}

function rejection(reason: unknown) {
  const event = new Event('unhandledrejection');
  Object.defineProperty(event, 'reason', { value: reason });
  return event;
}

let uninstall: () => void = () => undefined;

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: new Date('2026-09-30T08:00:00.000Z') });
});

afterEach(() => {
  uninstall();
  uninstall = () => undefined;
  vi.useRealTimers();
  window.localStorage.clear();
});

describe('client error reporting on the page', () => {
  it('ignores everything until it is installed, as in unit tests', async () => {
    const clientLog = await loadClientLog();
    clientLog.reportClientRenderError(new Error('boom'));
    // Vitest treats an error event nobody listens to as a failure of the run.
    const listener = () => undefined;
    window.addEventListener('error', listener);
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('ignored'), message: 'ignored' }));
    window.removeEventListener('error', listener);
    expect(queued()).toEqual([]);
  });

  it('reports uncaught errors and unhandled rejections from the window', async () => {
    const clientLog = await loadClientLog();
    uninstall = clientLog.installClientLogCollector();
    const error = new TypeError('Cannot read properties of undefined');
    error.stack = 'TypeError: Cannot read properties of undefined\n    at render (https://ha.local/casaui_static/assets/a.js:1:2)';
    window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }));
    window.dispatchEvent(rejection(new Error('Request failed')));
    window.dispatchEvent(rejection({ code: 'home_assistant_error', message: 'Service not found.' }));
    window.dispatchEvent(rejection({ entity_id: 'lock.front', state: 'unlocked' }));

    expect(queued().map(({ kind, message, stack }) => ({ kind, message, stack }))).toEqual([
      {
        kind: 'crash',
        message: 'TypeError: Cannot read properties of undefined',
        stack: 'at render (/casaui_static/assets/a.js:1:2)',
      },
      { kind: 'unhandled', message: 'Error: Request failed', stack: expect.any(String) },
      { kind: 'unhandled', message: 'home_assistant_error: Service not found.', stack: null },
      { kind: 'unhandled', message: 'Non-error value thrown (object)', stack: null },
    ]);
    expect(JSON.stringify(queued())).not.toMatch(/unlocked|lock\.front|ha\.local/);
  });

  it('skips the browser\'s own noise and aborted requests', async () => {
    const clientLog = await loadClientLog();
    uninstall = clientLog.installClientLogCollector();
    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }));
    window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }));
    window.dispatchEvent(rejection(new DOMException('The user aborted a request.', 'AbortError')));
    expect(queued()).toEqual([]);
  });

  it('skips the WebRTC player\'s teardown race but keeps its other errors', async () => {
    const clientLog = await loadClientLog();
    uninstall = clientLog.installClientLogCollector();
    const chrome = new DOMException(
      "Failed to read the 'buffered' property from 'SourceBuffer': This SourceBuffer has been removed from the parent media source.",
      'InvalidStateError',
    );
    Object.defineProperty(chrome, 'stack', {
      value: 'InvalidStateError: Failed\n    at SourceBuffer.<anonymous> (https://ha.local/webrtc/video-rtc.js:452:40)',
    });
    const safari = new DOMException('The object is in an invalid state.', 'InvalidStateError');
    Object.defineProperty(safari, 'stack', { value: '@https://ha.local/webrtc/video-rtc.js:452:39' });
    // As the integration loads it: with its version in the address.
    const versioned = new DOMException('Failed to read the buffered property.', 'InvalidStateError');
    Object.defineProperty(versioned, 'stack', {
      value: 'InvalidStateError: Failed\n    at SourceBuffer.<anonymous> (https://ha.local/webrtc/video-rtc.js?v=1.9.9:452:40)',
    });
    window.dispatchEvent(new ErrorEvent('error', { error: chrome, message: chrome.message }));
    window.dispatchEvent(new ErrorEvent('error', { error: safari, message: safari.message }));
    window.dispatchEvent(new ErrorEvent('error', { error: versioned, message: versioned.message }));
    window.dispatchEvent(
      new ErrorEvent('error', {
        message: 'Uncaught InvalidStateError: The object is in an invalid state.',
        filename: 'https://ha.local/webrtc/video-rtc.js',
        lineno: 452,
        colno: 39,
      }),
    );
    // The same error from Casa UI's own code is still a crash.
    const own = new DOMException('The object is in an invalid state.', 'InvalidStateError');
    Object.defineProperty(own, 'stack', { value: '    at play (https://ha.local/casaui_static/assets/a.js:1:2)' });
    window.dispatchEvent(new ErrorEvent('error', { error: own, message: own.message }));
    expect(queued().map(({ kind, message }) => ({ kind, message }))).toEqual([
      { kind: 'crash', message: 'InvalidStateError: The object is in an invalid state.' },
    ]);
  });

  it('tells a failed chunk load from a crash', async () => {
    const clientLog = await loadClientLog();
    uninstall = clientLog.installClientLogCollector();
    window.dispatchEvent(
      rejection(new TypeError('Failed to fetch dynamically imported module: https://ha.local/casaui_static/assets/Rooms-abc.js')),
    );
    clientLog.reportClientRenderError(new Error('Importing a module script failed.'), '\n    at Lazy\n    at MainBoard');
    clientLog.reportClientRenderError(new RangeError('Invalid time value'), '\n    at WeatherDetail (https://ha.local/a.js:3:4)');
    expect(queued().map(({ kind, message }) => ({ kind, message }))).toEqual([
      { kind: 'chunk_load', message: 'TypeError: Failed to fetch dynamically imported module: /casaui_static/assets/Rooms-abc.js' },
      { kind: 'chunk_load', message: 'Error: Importing a module script failed.' },
      { kind: 'render', message: 'RangeError: Invalid time value' },
    ]);
    expect(at(queued(), 2).stack).toContain('Components:\nat WeatherDetail (/a.js:3:4)');
  });

  it('sends through a registered connection and restores the queue on the next start', async () => {
    const first = await loadClientLog();
    uninstall = first.installClientLogCollector();
    first.reportClientRenderError(new Error('boom'));
    expect(queued()).toHaveLength(1);
    uninstall();

    // The next page life finds the queue and sends it once connected.
    const second = await loadClientLog();
    uninstall = second.installClientLogCollector();
    const send = vi.fn(async (_reports: ClientLogReport[]) => ({ accepted: 1, rejected: 0, throttled: 0 }));
    const unregister = second.registerClientLogTransport('bridge', send);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(at(send.mock.calls, 0)[0]).toEqual([expect.objectContaining({ kind: 'render', message: 'Error: boom' })]);
    expect(queued()).toEqual([]);
    unregister();
  });

  it('writes the queue when the page is hidden or goes away', async () => {
    const clientLog = await loadClientLog();
    uninstall = clientLog.installClientLogCollector();
    clientLog.reportClientIssue({ kind: 'crash', message: 'Error: first' });
    clientLog.reportClientIssue({ kind: 'crash', message: 'Error: first' });
    expect(at(queued(), 0).count).toBe(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(at(queued(), 0).count).toBe(2);
  });

  it('describes only what an error says about itself', async () => {
    const { describeThrown } = await loadClientLog();
    const error = new Error('');
    error.stack = 'Error\n    at a (/a.js:1:1)';
    expect(describeThrown(error)).toEqual({ message: 'Error', stack: '    at a (/a.js:1:1)' });
    expect(describeThrown('plain text')).toEqual({ message: 'plain text', stack: null });
    expect(describeThrown({ states: { 'sensor.x': 21 } })).toEqual({ message: 'Non-error value thrown (object)', stack: null });
    expect(describeThrown(null)).toEqual({ message: 'Non-error value thrown (null)', stack: null });
  });
});
