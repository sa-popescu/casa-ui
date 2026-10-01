import { cleanup, fireEvent, render as renderTestingLibrary, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import { SAMPLE_FINGERPRINT, sampleDocument, sampleRule } from '../../../services/notificationRulesProtocol.fixture';
import type { NotificationRule } from '../../../services/notificationRulesProtocol';
import SettingsNotificationsPage from './SettingsNotificationsPage';
import { at } from '../../../test/must';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });

const states: HaEntityStateMap = {
  'binary_sensor.refrigerator_door': { state: 'off', rawAttributes: { friendly_name: 'Ușa frigiderului', device_class: 'door' } },
  'cover.garage': { state: 'closed', rawAttributes: { friendly_name: 'Garaj', supported_features: 3 } },
};

const recipients = {
  people: [
    { id: 'person.andrei', name: 'Andrei', services: ['mobile_app_iphone_andrei'] },
    { id: 'person.andreea', name: 'Andreea', services: ['mobile_app_iphone_andreea'] },
  ],
  devices: [
    { id: 'mobile_app_iphone_andrei', name: 'iPhone - Andrei', person: 'person.andrei' },
    { id: 'mobile_app_iphone_andreea', name: 'iPhone - Andreea', person: 'person.andreea' },
    { id: 'mobile_app_lenovotablet', name: 'LenovoTablet', person: null },
  ],
};

function snapshot(rules: NotificationRule[], fingerprint: string | null = SAMPLE_FINGERPRINT) {
  return {
    document: 'notifications',
    value: fingerprint ? sampleDocument(...rules) : null,
    revision: 2,
    updated_at: '2026-09-30T09:00:00+00:00',
    fingerprint,
    recipients,
    rule_status: { r1: { last_sent_at: '2026-09-30T08:15:00+00:00', entities: 1, active: 0, snoozed: 0 } },
    language: 'ro',
  };
}

type Handler = (message: Record<string, unknown>) => unknown;

function api(handlers: Record<string, Handler>) {
  return vi.fn(async (message: Record<string, unknown>) => {
    const handler = handlers[String(message.type)];
    if (!handler) throw new Error('Unknown command.');
    return handler(message);
  });
}

const fridge = sampleRule('left_open', { name: 'Frigider' });
const emptyHistory = () => ({ entries: [] });

beforeEach(() => {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

describe('SettingsNotificationsPage', () => {
  it('lists the rules with what they watch, who gets them and when they last sent', async () => {
    const callApi = api({ 'casaui/notifications/get': () => snapshot([fridge]), 'casaui/notifications/history': emptyHistory });
    render(<SettingsNotificationsPage connected canManage states={states} callApi={callApi} />);
    await screen.findByText('Frigider');
    expect(screen.getByText(/Ușa frigiderului · 5 minute · Andrei/)).toBeTruthy();
    expect(screen.getByText(/Ultima trimitere/)).toBeTruthy();
    expect(screen.getByText(/1 regulă activă\. Home Assistant le rulează singur și trimite textele în Română/)).toBeTruthy();
    expect(callApi).toHaveBeenCalledWith({ type: 'casaui/notifications/get' }, { reportError: false, throwOnError: true });
    expect(screen.getByText('Nu s-a trimis nimic încă.')).toBeTruthy();
  });

  it('turns a rule off, applying the change again after a conflict', async () => {
    const other = sampleRule('safety', { id: 'r9', name: 'Scurgeri' });
    const writes: Array<Record<string, unknown>> = [];
    const callApi = api({
      'casaui/notifications/get': () => snapshot([fridge]),
      'casaui/notifications/history': emptyHistory,
      'casaui/notifications/set': (message) => {
        writes.push(message);
        if (writes.length === 1) {
          // Another administrator added a rule meanwhile.
          return { status: 'conflict', ...snapshot([fridge, other], 'b'.repeat(64)) };
        }
        return { status: 'saved', ...snapshot((message.value as { rules: NotificationRule[] }).rules, 'c'.repeat(64)) };
      },
    });
    render(<SettingsNotificationsPage connected canManage states={states} callApi={callApi} />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Activează regula Frigider' }));
    await screen.findByText('Regulile au fost salvate.');
    expect(writes).toHaveLength(2);
    expect(at(writes, 0).expected_fingerprint).toBe(SAMPLE_FINGERPRINT);
    expect(at(writes, 1).expected_fingerprint).toBe('b'.repeat(64));
    const rules = (at(writes, 1).value as { rules: NotificationRule[] }).rules;
    expect(rules.map((rule) => [rule.id, rule.enabled])).toEqual([['r1', false], ['r9', true]]);
  });

  it('adds a rule from a template and saves it', async () => {
    const writes: Array<Record<string, unknown>> = [];
    const callApi = api({
      'casaui/notifications/get': () => snapshot([], null),
      'casaui/notifications/history': emptyHistory,
      'casaui/notifications/set': (message) => {
        writes.push(message);
        return { status: 'saved', ...snapshot((message.value as { rules: NotificationRule[] }).rules, 'c'.repeat(64)) };
      },
    });
    render(<SettingsNotificationsPage connected canManage states={states} callApi={callApi} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Adaugă o regulă' }));
    fireEvent.click(screen.getByRole('button', { name: /A rămas deschis/ }));
    const save = screen.getByRole('button', { name: 'Salvează' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByText('Alege cel puțin o entitate.')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Garaj/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /LenovoTablet/ }));
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await screen.findByText('Regulile au fost salvate.');
    expect(at(writes, 0).expected_fingerprint).toBeNull();
    const [rule] = (at(writes, 0).value as { rules: NotificationRule[] }).rules;
    expect(rule).toMatchObject({
      kind: 'left_open',
      entities: ['cover.garage'],
      recipients: ['person.andrei', 'person.andreea', 'mobile_app_lenovotablet'],
      minutes: 10,
    });
  });

  it('sends a test and shows the history', async () => {
    const callApi = api({
      'casaui/notifications/get': () => snapshot([fridge]),
      'casaui/notifications/history': () => ({
        entries: [
          { at: '2026-09-30T10:00:00+00:00', event: 'action', rule_id: 'r1', rule_name: 'Frigider', rule_kind: 'left_open', entity_id: 'binary_sensor.refrigerator_door', entity_name: 'Ușa frigiderului', recipients: [], outcome: 'snoozed', verb: 'snooze', user_name: 'Andreea' },
        ],
      }),
      'casaui/notifications/test': () => ({ status: 'sent', targets: ['LenovoTablet'] }),
    });
    render(<SettingsNotificationsPage connected canManage states={states} callApi={callApi} />);
    const history = (await screen.findByRole('heading', { name: 'Istoric' })).closest('section') as HTMLElement;
    await within(history).findByText('Amânată 1 h');
    expect(within(history).getByText(/Ușa frigiderului · Amână 1 h · Andreea/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Către'), { target: { value: 'mobile_app_lenovotablet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trimite un test' }));
    await screen.findByText(/Trimis către LenovoTablet/);
    expect(callApi).toHaveBeenCalledWith(
      { type: 'casaui/notifications/test', recipient: 'mobile_app_lenovotablet' },
      { reportError: false, throwOnError: true },
    );
  });

  it('shows a member the rules read-only, through the summary alone', async () => {
    const callApi = api({
      'casaui/notifications/summary': () => ({
        rules: [
          { id: 'r1', kind: 'left_open', name: 'Frigider', enabled: true, entities: ['binary_sensor.refrigerator_door'], minutes: 5, mode: null, threshold: null, state: null, action: null, quiet_hours: { start: '22:00', end: '07:00' }, repeat_minutes: null, recipients: ['Andrei', 'LenovoTablet'] },
          { id: 'r2', kind: 'safety', name: '', enabled: false, entities: [], minutes: 0, mode: null, threshold: null, state: null, action: null, quiet_hours: null, repeat_minutes: 10, recipients: ['Andreea'] },
        ],
      }),
    });
    render(<SettingsNotificationsPage connected canManage={false} states={states} callApi={callApi} />);
    await screen.findByText('Frigider');
    expect(screen.getByText('Rămas deschis mai mult de 5 minute: Ușa frigiderului.')).toBeTruthy();
    expect(screen.getByText('Liniște între 22:00 și 07:00.')).toBeTruthy();
    expect(screen.getByText('O primesc: Andrei, LenovoTablet')).toBeTruthy();
    expect(screen.getByText('Apă, fum sau gaz, imediat: Toți senzorii de apă, fum și gaz.')).toBeTruthy();
    expect(screen.getByText('Oprită')).toBeTruthy();
    // Read-only: no switches, no editor, no test, no history.
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Adaugă o regulă' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trimite un test' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Istoric' })).toBeNull();
    expect(callApi.mock.calls.map(([message]) => message.type)).toEqual(['casaui/notifications/summary']);
  });

  it('explains an integration without notifications', async () => {
    const callApi = api({});
    render(<SettingsNotificationsPage connected canManage states={states} callApi={callApi} />);
    await waitFor(() => expect(screen.getByText(/nu trimite încă notificări/)).toBeTruthy());
  });
});
