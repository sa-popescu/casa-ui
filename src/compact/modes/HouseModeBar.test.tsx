// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HaDataProvider } from '../../context/HaDataContext';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { createHaEntityStore } from '../../services/haEntityStore';
import { createHaRegistryService } from '../../services/haRegistryService';
import { sampleHouseModesAnswer } from '../../services/houseModes.fixture';
import type { MockEntityStateMap } from '../../types/ha';
import { subscribeToasts } from '../shell/toastBus';
import type { ToastDraft } from '../shell/toastQueue';
import { HouseModeBar } from './HouseModeBar';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function activation(modeId: string, overrides: Record<string, unknown> = {}) {
  return {
    mode_id: modeId,
    mode_name: modeId,
    status: 'ok',
    actions: 1,
    calls: 1,
    succeeded: 1,
    failed: 0,
    failures: [],
    skipped: 0,
    pending: 0,
    started_at: '2026-09-30T20:00:00+00:00',
    finished_at: '2026-09-30T20:00:01+00:00',
    source: 'user',
    trigger: null,
    user_id: 'u1',
    user_name: 'Andrei',
    ...overrides,
  };
}

function setup(states: MockEntityStateMap = {}, respond?: (message: Record<string, unknown>) => unknown) {
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    if (respond) return respond(message);
    if (message.type === 'casaui/modes/get') return sampleHouseModesAnswer();
    return activation(String(message.mode_id));
  });
  const store = createHaEntityStore(states);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider>
      <HaDataProvider store={store} registries={createHaRegistryService()}>{children}</HaDataProvider>
    </I18nProvider>
  );
  const view = render(<HouseModeBar callApi={callApi} connected />, { wrapper });
  return { callApi, store, view };
}

describe('HouseModeBar', () => {
  it('shows the modes with the active one pressed, and switches with one tap', async () => {
    const toasts: ToastDraft[] = [];
    const unsubscribe = subscribeToasts((draft) => toasts.push(draft));
    const { callApi } = setup();
    const away = await screen.findByRole('button', { name: 'Plecat' });
    expect(screen.getByRole('heading', { name: 'House mode' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Acasă' }).getAttribute('aria-pressed')).toBe('true');
    expect(away.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(away);
    await waitFor(() => expect(callApi).toHaveBeenCalledWith({ type: 'casaui/modes/activate', mode_id: 'away' }, expect.anything()));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Plecat' }).getAttribute('aria-pressed')).toBe('true'));
    expect(toasts.at(-1)).toMatchObject({ tone: 'success', title: 'House set to Plecat' });
    unsubscribe();
  });

  it('asks before a mode that turns climate off, and runs it only when confirmed', async () => {
    const { callApi } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Noapte' }));
    expect(await screen.findByText('Switch to Noapte?')).toBeTruthy();
    expect(screen.getByText('It turns heating or cooling off.')).toBeTruthy();
    expect(callApi).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'casaui/modes/activate' }), expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(callApi).toHaveBeenCalledWith({ type: 'casaui/modes/activate', mode_id: 'night' }, expect.anything()));
  });

  it('names the devices that failed', async () => {
    const toasts: ToastDraft[] = [];
    const unsubscribe = subscribeToasts((draft) => toasts.push(draft));
    setup({ 'light.hol': { state: 'on', rawAttributes: { friendly_name: 'Hall light' } } }, (message) =>
      message.type === 'casaui/modes/get'
        ? sampleHouseModesAnswer()
        : activation('away', {
            status: 'partial',
            succeeded: 2,
            failed: 1,
            failures: [{ action: 0, kind: 'lights', entity_id: 'light.hol', error: 'timeout' }],
          }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Plecat' }));
    await waitFor(() => expect(toasts.at(-1)).toMatchObject({ tone: 'failure', title: 'Plecat: 1 action failed', message: 'Not working: Hall light' }));
    unsubscribe();
  });

  it('follows the select entity for the mode the house is in', async () => {
    setup({ 'select.casaui_mod_casa': { state: 'Noapte', rawAttributes: { mode_id: 'night', options: ['Acasă', 'Plecat', 'Noapte', 'Vacanță'] } } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Noapte' }).getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByRole('button', { name: 'Acasă' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows nothing when the integration has no modes', async () => {
    const { callApi, view } = setup({}, () => {
      throw new Error('Unknown command.');
    });
    await waitFor(() => expect(callApi).toHaveBeenCalled());
    expect(view.container.querySelector('.cx-modes')).toBeNull();
  });

  it('keeps the title for screen readers only when asked', async () => {
    const callApi = vi.fn(async () => sampleHouseModesAnswer());
    render(<HouseModeBar callApi={callApi} connected hideTitle />, { wrapper: I18nProvider });
    const heading = await screen.findByRole('heading', { name: 'House mode' });
    expect(heading.className).toContain('sr-only');
  });
});
