import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useClientLogTransport } from './useClientLogTransport';
import { at } from '../test/must';

const clientLog = vi.hoisted(() => ({
  unregister: vi.fn(),
  register: vi.fn(),
  note: vi.fn(),
}));

vi.mock('../services/clientLog', () => ({
  registerClientLogTransport: (...args: unknown[]) => {
    clientLog.register(...args);
    return clientLog.unregister;
  },
  noteClientLogConnectionStatus: (...args: unknown[]) => clientLog.note(...args),
}));

beforeEach(() => {
  clientLog.register.mockClear();
  clientLog.unregister.mockClear();
  clientLog.note.mockClear();
});

describe('useClientLogTransport', () => {
  it('lends the connection while it is up and notes every status', async () => {
    const callApi = vi.fn(async () => ({ accepted: 1 }));
    const { rerender, unmount } = renderHook((props: { status: string }) =>
      useClientLogTransport({ source: 'bridge', status: props.status, enabled: true, callApi }),
    { initialProps: { status: 'connecting' } });
    expect(clientLog.note).toHaveBeenLastCalledWith('bridge', 'connecting');
    expect(clientLog.register).not.toHaveBeenCalled();

    rerender({ status: 'connected' });
    expect(clientLog.register).toHaveBeenCalledTimes(1);
    const send = at(clientLog.register.mock.calls, 0)[1] as (reports: unknown[]) => Promise<unknown>;
    await send([{ kind: 'crash' }]);
    expect(callApi).toHaveBeenCalledWith(
      { type: 'casaui/client_log/report', reports: [{ kind: 'crash' }] },
      { reportError: false, throwOnError: true },
    );

    rerender({ status: 'reconnecting' });
    expect(clientLog.unregister).toHaveBeenCalledTimes(1);
    expect(clientLog.note).toHaveBeenLastCalledWith('bridge', 'reconnecting');
    unmount();
  });

  it('does nothing for a connection that is not in use', () => {
    renderHook(() => useClientLogTransport({ source: 'bridge', status: 'connected', enabled: false, callApi: vi.fn() }));
    expect(clientLog.register).not.toHaveBeenCalled();
    expect(clientLog.note).not.toHaveBeenCalled();
  });
});
