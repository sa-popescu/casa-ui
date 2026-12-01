// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HaDataProvider } from '../../../context/HaDataContext';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { createHaEntityStore } from '../../../services/haEntityStore';
import { createHaRegistryService } from '../../../services/haRegistryService';
import { validatePanelApiMessage } from '../../../services/panelBridgeAllowList';
import type { HaEntityStateMap } from '../../../types/ha';
import { HomeAgendaGlance } from './HomeAgendaGlance';

const NOW = new Date(2026, 11, 1, 12, 0);
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

type Item = { uid: string; summary: string; status: string };

function fakeHa(items: Item[], { refuse = false } = {}) {
  const calls: Record<string, unknown>[] = [];
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    calls.push(message);
    // Everything goes through the bridge's own checks.
    if (!validatePanelApiMessage(message)) throw new Error('not allowed');
    const key = `${message.domain}.${message.service}`;
    if (key === 'calendar.get_events') {
      return {
        response: {
          'calendar.familie': {
            events: [
              { start: local(1, 18, 30), end: local(1, 19, 30), summary: 'Ședință' },
              { start: local(1, 20), end: local(1, 21), summary: 'Film' },
              { start: '2026-12-03', end: '2026-12-04', summary: 'Ziua lui Dan' },
            ],
          },
        },
      };
    }
    if (key === 'todo.get_items') {
      return { response: { 'todo.cumparaturi': { items: items.map((item) => ({ ...item })) } } };
    }
    if (refuse) throw new Error('refused');
    const data = message.service_data as Record<string, string>;
    const text = data.item ?? '';
    const status = data.status ?? '';
    if (key === 'todo.add_item') items.push({ uid: `u${items.length + 1}`, summary: text, status: 'needs_action' });
    if (key === 'todo.update_item') items.forEach((item) => item.uid === text && (item.status = status));
    if (key === 'todo.remove_item') items.splice(items.findIndex((item) => item.uid === text), 1);
    return { context: {} };
  });
  return { callApi, calls };
}

const STATES: HaEntityStateMap = {
  'calendar.familie': { state: 'off', rawAttributes: { friendly_name: 'Familie' } },
  'todo.cumparaturi': { state: '2', rawAttributes: { friendly_name: 'Cumpărături' } },
};

function renderGlance(states: HaEntityStateMap, callApi: ReturnType<typeof fakeHa>['callApi']) {
  return render(
    <I18nProvider>
      <HaDataProvider store={createHaEntityStore(states)} registries={createHaRegistryService()}>
        <HomeAgendaGlance connected callApi={callApi} />
      </HaDataProvider>
    </I18nProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  document.body.style.overflow = '';
});

describe('HomeAgendaGlance', () => {
  it('draws nothing in a house without calendars or lists, and asks nothing', () => {
    const { callApi } = fakeHa([]);
    const { container } = renderGlance({ 'light.lamp': { state: 'on' } }, callApi);
    expect(container.innerHTML).toBe('');
    expect(callApi).not.toHaveBeenCalled();
  });

  it('says it is reading the calendar until it answers, then that today is empty', async () => {
    let answer: (value: unknown) => void = () => {};
    const callApi = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    renderGlance({ 'calendar.familie': STATES['calendar.familie']! }, callApi as never);
    expect((await screen.findByRole('button', { name: /^Today:/ })).textContent).toContain('Reading the calendar…');
    await act(async () => answer({ response: { 'calendar.familie': { events: [] } } }));
    expect(screen.getByRole('button', { name: /^Today:/ }).textContent).toContain('Nothing on the calendar today');
  });

  it('shows today’s next event and the open items, and the week in its sheet', async () => {
    const { callApi, calls } = fakeHa([
      { uid: 'u1', summary: 'Lapte', status: 'needs_action' },
      { uid: 'u2', summary: 'Pâine', status: 'needs_action' },
      { uid: 'u3', summary: 'Ouă', status: 'completed' },
    ]);
    renderGlance(STATES, callApi);
    const card = await screen.findByRole('button', { name: /Today: .*Ședință/ });
    expect(card.textContent).toContain('and 1 more today');
    expect(card.textContent).toContain('2 things on the lists');
    const events = calls.find((call) => call.domain === 'calendar');
    expect(events).toMatchObject({ return_response: true, target: { entity_id: ['calendar.familie'] } });

    fireEvent.click(card);
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Ziua lui Dan')).toBeTruthy();
    expect(within(sheet).getAllByRole('heading', { level: 4 })[0]?.textContent).toBe('Today');
    expect(within(sheet).getByRole('checkbox', { name: 'Lapte' }).getAttribute('aria-checked')).toBe('false');
    expect(within(sheet).queryByRole('checkbox', { name: 'Ouă' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done (1)' }));
    expect(within(sheet).getByRole('checkbox', { name: 'Ouă' }).getAttribute('aria-checked')).toBe('true');
  });

  it('ticks, adds and removes items through Home Assistant’s todo actions', async () => {
    const items = [{ uid: 'u1', summary: 'Lapte', status: 'needs_action' }];
    const { callApi, calls } = fakeHa(items);
    renderGlance(STATES, callApi);
    fireEvent.click(await screen.findByRole('button', { name: /Today:/ }));
    const sheet = await screen.findByRole('dialog');
    await within(sheet).findByRole('checkbox', { name: 'Lapte' });

    await act(async () => {
      fireEvent.click(within(sheet).getByRole('checkbox', { name: 'Lapte' }));
    });
    expect(calls).toContainEqual(expect.objectContaining({
      domain: 'todo', service: 'update_item', service_data: { item: 'u1', status: 'completed' }, target: { entity_id: 'todo.cumparaturi' },
    }));

    const field = within(sheet).getByRole('textbox', { name: 'Add to Cumpărături' });
    fireEvent.change(field, { target: { value: '  Mere  ' } });
    await act(async () => {
      fireEvent.submit(field.closest('form')!);
    });
    expect(calls).toContainEqual(expect.objectContaining({ service: 'add_item', service_data: { item: 'Mere' } }));
    expect((field as HTMLInputElement).value).toBe('');
    await within(sheet).findByRole('checkbox', { name: 'Mere' });
    await waitFor(() => expect((within(sheet).getByRole('checkbox', { name: 'Mere' }) as HTMLButtonElement).disabled).toBe(false));

    await act(async () => {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Remove Mere' }));
    });
    expect(calls).toContainEqual(expect.objectContaining({ service: 'remove_item', service_data: { item: 'u2' } }));
    await waitFor(() => expect(within(sheet).queryByRole('checkbox', { name: 'Mere' })).toBeNull());
  });

  it('says so when Home Assistant refuses a change, and shows the list as it is', async () => {
    const { callApi } = fakeHa([{ uid: 'u1', summary: 'Lapte', status: 'needs_action' }], { refuse: true });
    renderGlance(STATES, callApi);
    fireEvent.click(await screen.findByRole('button', { name: /Today:/ }));
    const sheet = await screen.findByRole('dialog');
    await act(async () => {
      fireEvent.click(await within(sheet).findByRole('button', { name: 'Remove Lapte' }));
    });
    expect((await within(sheet).findByRole('alert')).textContent).toContain('did not save');
    expect(await within(sheet).findByRole('checkbox', { name: 'Lapte' })).toBeTruthy();
  });
});
