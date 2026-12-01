import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLookPreferences, readLookPreferences, writeLookPreferences } from '../services/lookPreferences';
import { setHiddenMenuModules } from '../services/menuModules';
import type { DashboardAppearanceMode, DashboardBackgroundPreset } from '../theme/dashboardTheme';
import { useAccountPreferencesSync } from './useAccountPreferencesSync';

const STORED = {
  theme: 'dark',
  background: 'ocean-mist',
  look: { weatherScene: 'still', weatherGlass: false, activeTiles: 'filled' },
  hidden_menu: ['tv'],
};

function setup(answer: unknown, theme: DashboardAppearanceMode = 'auto') {
  const calls: Record<string, unknown>[] = [];
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    calls.push(message);
    return message.type === 'frontend/get_user_data' ? answer : null;
  });
  const setAppearanceMode = vi.fn();
  const setBackground = vi.fn();
  const props = {
    connected: true,
    callApi: callApi as never,
    appearanceMode: theme,
    setAppearanceMode,
    background: 'neutral' as DashboardBackgroundPreset,
    setBackground,
  };
  const view = renderHook((p: typeof props) => useAccountPreferencesSync(p), { initialProps: props });
  return { calls, setAppearanceMode, setBackground, view, props };
}

beforeEach(() => {
  window.localStorage.clear();
  clearLookPreferences();
  vi.useRealTimers();
});
afterEach(() => {
  window.localStorage.clear();
  clearLookPreferences();
});

describe("the account's look on every device", () => {
  it("applies the account's look on a device that connects", async () => {
    const { setAppearanceMode, setBackground } = setup({ value: STORED });
    await waitFor(() => expect(setAppearanceMode).toHaveBeenCalledWith('dark'));
    expect(setBackground).toHaveBeenCalledWith('ocean-mist');
    expect(readLookPreferences()).toEqual(STORED.look);
    expect(JSON.parse(window.localStorage.getItem('casaui.menu.hidden.v1') ?? '[]')).toEqual(['tv']);
  });

  it('a new, untouched device never writes over the account', async () => {
    const { calls } = setup({ value: null });
    await waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(calls.some((call) => call.type === 'frontend/set_user_data')).toBe(false);
  });

  it("gives the account this device's look when it has none, and then each change", async () => {
    writeLookPreferences({ activeTiles: 'filled' });
    const { calls, view, props } = setup({ value: null }, 'light');
    await waitFor(() => expect(calls.some((call) => call.type === 'frontend/set_user_data')).toBe(true));
    expect(calls.at(-1)).toMatchObject({ key: 'casaui_preferences', value: { theme: 'light', look: { activeTiles: 'filled' } } });

    act(() => setHiddenMenuModules(['security']));
    view.rerender({ ...props, appearanceMode: 'light' });
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ value: { hidden_menu: ['security'] } }), { timeout: 2000 });
  });
});
