import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSharedPresentationSetting } from './useSharedPresentationSetting';

type Value = string[];

const BROWSER_KEY = 'test.shared-setting.browser';
const MARKER_KEY = 'test.shared-setting.adopted';

function readBrowser(): Value {
  const raw = window.localStorage.getItem(BROWSER_KEY);
  return raw ? (JSON.parse(raw) as Value) : [];
}

function writeBrowser(value: Value) {
  window.localStorage.setItem(BROWSER_KEY, JSON.stringify(value));
}

type Props = {
  shared: Value | null | undefined;
  canPublish?: boolean;
  publish?: (next: Value, base: Value) => Promise<{ ok: boolean; code?: string }>;
  onPublishFailed?: (code: string | undefined) => void;
};

function renderSetting(initialProps: Props) {
  return renderHook(
    ({ shared, canPublish = true, publish, onPublishFailed }: Props) => useSharedPresentationSetting<Value>({
      shared,
      canPublish,
      publish,
      readBrowser,
      writeBrowser,
      isEmpty: (value) => value.length === 0,
      isEqual: (left, right) => JSON.stringify(left) === JSON.stringify(right),
      adoptionMarkerKey: MARKER_KEY,
      debounceMs: 20,
      onPublishFailed,
    }),
    { initialProps },
  );
}

describe('useSharedPresentationSetting', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('publishes the browser copy once when the house has none, and keeps showing it meanwhile', async () => {
    writeBrowser(['binary_sensor.door']);
    let resolvePublish: (value: { ok: boolean }) => void = () => undefined;
    const publish = vi.fn(() => new Promise<{ ok: boolean }>((resolve) => { resolvePublish = resolve; }));
    const { result, rerender } = renderSetting({ shared: [], publish });

    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish).toHaveBeenCalledWith(['binary_sensor.door'], []);
    expect(result.current.value).toEqual(['binary_sensor.door']);

    rerender({ shared: [], publish });
    expect(publish).toHaveBeenCalledTimes(1);

    await act(async () => resolvePublish({ ok: true }));
    // HA now holds the migrated copy: it is adopted, and never migrated again.
    rerender({ shared: ['binary_sensor.door'], publish });
    await waitFor(() => expect(window.localStorage.getItem(MARKER_KEY)).toBe('1'));
    expect(result.current.value).toEqual(['binary_sensor.door']);
  });

  it('never migrates for a user who cannot write the house configuration', async () => {
    writeBrowser(['binary_sensor.door']);
    const publish = vi.fn(async () => ({ ok: true }));
    const { result } = renderSetting({ shared: [], canPublish: false, publish });

    await act(async () => undefined);
    expect(publish).not.toHaveBeenCalled();
    // Every device shows the house value, and the local copy is left for a
    // later session that is allowed to publish it.
    expect(result.current.value).toEqual([]);
    expect(readBrowser()).toEqual(['binary_sensor.door']);
    expect(window.localStorage.getItem(MARKER_KEY)).toBeNull();
  });

  it('takes an existing house value over the browser copy and mirrors it for offline use', async () => {
    writeBrowser(['binary_sensor.old']);
    const publish = vi.fn(async () => ({ ok: true }));
    const { result } = renderSetting({ shared: ['binary_sensor.house'], publish });

    expect(result.current.value).toEqual(['binary_sensor.house']);
    await waitFor(() => expect(readBrowser()).toEqual(['binary_sensor.house']));
    expect(window.localStorage.getItem(MARKER_KEY)).toBe('1');
    expect(publish).not.toHaveBeenCalled();
  });

  it('does not resurrect a stale browser copy once this browser has adopted the house value', async () => {
    writeBrowser(['binary_sensor.stale']);
    window.localStorage.setItem(MARKER_KEY, '1');
    const publish = vi.fn(async () => ({ ok: true }));
    const { result } = renderSetting({ shared: [], publish });

    await waitFor(() => expect(readBrowser()).toEqual([]));
    expect(result.current.value).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('keeps using the browser copy while the house configuration is out of reach', () => {
    writeBrowser(['binary_sensor.door']);
    const { result } = renderSetting({ shared: null, publish: vi.fn(async () => ({ ok: true })) });

    act(() => result.current.update((current) => [...current, 'binary_sensor.window']));
    expect(result.current.value).toEqual(['binary_sensor.door', 'binary_sensor.window']);
    expect(readBrowser()).toEqual(['binary_sensor.door', 'binary_sensor.window']);
  });

  it('coalesces quick edits into one publish based on the value they started from', async () => {
    const publish = vi.fn(async () => ({ ok: true }));
    const { result } = renderSetting({ shared: ['a'], publish });

    act(() => result.current.update((current) => [...current, 'b']));
    act(() => result.current.update((current) => [...current, 'c']));
    expect(result.current.value).toEqual(['a', 'b', 'c']);

    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish).toHaveBeenCalledWith(['a', 'b', 'c'], ['a']);
  });

  it('drops a rejected edit and reports why', async () => {
    const publish = vi.fn(async () => ({ ok: false, code: 'server_conflict' }));
    const onPublishFailed = vi.fn();
    const { result } = renderSetting({ shared: ['a'], publish, onPublishFailed });

    act(() => result.current.update(() => []));
    expect(result.current.value).toEqual([]);

    await waitFor(() => expect(onPublishFailed).toHaveBeenCalledWith('server_conflict'));
    expect(result.current.value).toEqual(['a']);
  });

  it('turns a throwing publisher into a reported failure', async () => {
    const publish = vi.fn(async () => {
      throw new Error('socket closed');
    });
    const onPublishFailed = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderSetting({ shared: ['a'], publish, onPublishFailed });

    act(() => result.current.update(() => ['b']));
    await waitFor(() => expect(onPublishFailed).toHaveBeenCalledWith('server_unavailable'));
    expect(result.current.value).toEqual(['a']);
    consoleError.mockRestore();
  });

  it('behaves like plain browser storage when the host provides no shared value', () => {
    writeBrowser(['a']);
    const { result } = renderSetting({ shared: undefined });

    act(() => result.current.update(() => ['b']));
    expect(result.current.value).toEqual(['b']);
    expect(readBrowser()).toEqual(['b']);
  });
});
