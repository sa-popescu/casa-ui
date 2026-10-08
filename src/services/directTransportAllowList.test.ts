import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHaLiveConnection } from '../hooks/useHaLiveConnection';
import { validatePanelApiMessage, validatePanelServiceRequest } from '../hooks/useHaPanelBridgeConnection';
import { must } from '../test/must';
import { PANEL_MESSAGE_SAMPLES, PANEL_SERVICE_SAMPLES } from './panelMessageSamples.fixture';

// The direct connection has one gate in front of its socket. A test of the
// validator shows what the gate would say; this one sends real messages
// through the hook and looks at the socket, which is what shows the gate is
// actually in the way.

const mocks = vi.hoisted(() => {
  const connection = {
    connected: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    close: vi.fn(),
    reconnect: vi.fn(),
    ping: vi.fn(async () => true),
    sendMessagePromise: vi.fn(async (_message: Record<string, unknown>): Promise<unknown> => null),
    options: { auth: null as unknown },
  };
  return {
    connection,
    callService: vi.fn(
      async (_connection: unknown, _domain: string, _service: string, _data: unknown): Promise<unknown> => undefined,
    ),
  };
});

vi.mock('home-assistant-js-websocket', () => ({
  ERR_CANNOT_CONNECT: 1,
  ERR_INVALID_AUTH: 2,
  ERR_CONNECTION_LOST: 3,
  ERR_HASS_HOST_REQUIRED: 4,
  ERR_INVALID_HTTPS_TO_HTTP: 5,
  ERR_INVALID_AUTH_CALLBACK: 6,
  callService: mocks.callService,
  createConnection: vi.fn(async () => mocks.connection),
  createLongLivedTokenAuth: vi.fn(() => ({ type: 'token' })),
  getAuth: vi.fn(async () => ({ type: 'oauth' })),
  subscribeEntities: vi.fn(() => vi.fn()),
}));

// Evaluates the bridge that actually ships, like panelBridgeDevices.test.ts.
function loadBridge() {
  const documentation = readFileSync(resolve(process.cwd(), 'docs/home-assistant-panel-bridge.md'), 'utf8');
  const match = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/);
  if (!match) throw new Error('The panel bridge source is missing from the documentation.');
  const source = must(match[1], 'the panel bridge source').replace(
    'customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
    'if (!customElements.get("ha-dashboard-builder-panel")) customElements.define("ha-dashboard-builder-panel", HaDashboardBuilderPanel);',
  );
  const factory = new Function(`${source}\nreturn { isValidWsMessage };`) as () => {
    isValidWsMessage: (message: unknown) => boolean;
  };
  return factory();
}

// Connected, with the hook's own first messages (the area list) forgotten.
async function connected() {
  const hook = renderHook(() => useHaLiveConnection({ url: 'https://ha.example.test', token: 'token' }));
  await act(async () => hook.result.current.connect());
  mocks.connection.sendMessagePromise.mockClear();
  mocks.callService.mockClear();
  return hook.result;
}

const named = <TSample extends { name: string }>(rows: TSample[]) => rows.map((row) => [row.name, row] as const);
const messagesOf = (family: string) => PANEL_MESSAGE_SAMPLES.filter((sample) => sample.family === family);
const FAMILIES = [...new Set(PANEL_MESSAGE_SAMPLES.map((sample) => sample.family))];

beforeEach(() => {
  mocks.connection.connected = true;
});

afterEach(cleanup);

describe('the sample messages', () => {
  const bridge = loadBridge();

  it.each(named(PANEL_MESSAGE_SAMPLES))('say what the app and the panel script say: %s', (_name, sample) => {
    expect(validatePanelApiMessage(sample.message)).toBe(sample.allowed);
    expect(bridge.isValidWsMessage(sample.message)).toBe(sample.allowed);
  });

  it.each(named(PANEL_SERVICE_SAMPLES))('say what the app says about a service call: %s', (_name, sample) => {
    expect(validatePanelServiceRequest(sample.domain, sample.service, sample.data)).toBe(sample.allowed);
  });

  it('hold both an allowed and a refused message for every family', () => {
    for (const family of FAMILIES.filter((name) => name !== 'sessions' && name !== 'everything else')) {
      expect(messagesOf(family).some((sample) => sample.allowed), `${family}: an allowed one`).toBe(true);
      expect(messagesOf(family).some((sample) => !sample.allowed), `${family}: a refused one`).toBe(true);
    }
    // Nothing of these two kinds may pass at all.
    expect(messagesOf('sessions').every((sample) => !sample.allowed)).toBe(true);
    expect(messagesOf('everything else').every((sample) => !sample.allowed)).toBe(true);
  });
});

describe.each(FAMILIES)('the direct connection and %s', (family) => {
  it.each(named(messagesOf(family).filter((sample) => sample.allowed)))('sends %s', async (_name, sample) => {
    const result = await connected();

    await act(async () => {
      await result.current.callApi(sample.message, { reportError: false });
    });

    expect(mocks.connection.sendMessagePromise).toHaveBeenCalledTimes(1);
    expect(mocks.connection.sendMessagePromise).toHaveBeenCalledWith(sample.message);
  });

  it.each(named(messagesOf(family).filter((sample) => !sample.allowed)))('never sends %s', async (_name, sample) => {
    const result = await connected();

    await act(async () => {
      expect(await result.current.callApi(sample.message, { reportError: false })).toBeNull();
      await expect(
        result.current.callApi(sample.message, { reportError: false, throwOnError: true }),
      ).rejects.toThrow('This Home Assistant request type is not allowed.');
    });

    expect(mocks.connection.sendMessagePromise).not.toHaveBeenCalled();
  });
});

describe('the direct connection and service calls', () => {
  it.each(named(PANEL_SERVICE_SAMPLES.filter((sample) => sample.allowed)))('sends %s', async (_name, sample) => {
    const result = await connected();

    await act(async () => {
      expect(await result.current.callService(sample.domain, sample.service, sample.data)).toBe(true);
    });

    expect(mocks.callService).toHaveBeenCalledWith(mocks.connection, sample.domain, sample.service, sample.data);
  });

  it.each(named(PANEL_SERVICE_SAMPLES.filter((sample) => !sample.allowed)))('never sends %s', async (_name, sample) => {
    const result = await connected();

    await act(async () => {
      expect(await result.current.callService(sample.domain, sample.service, sample.data)).toBe(false);
    });

    expect(mocks.callService).not.toHaveBeenCalled();
    expect(mocks.connection.sendMessagePromise).not.toHaveBeenCalled();
  });
});
