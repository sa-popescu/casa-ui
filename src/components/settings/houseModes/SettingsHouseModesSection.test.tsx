// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../../i18n/I18nProvider';
import { SAMPLE_HOUSE_MODES_FINGERPRINT, sampleHouseModesAnswer } from '../../../services/houseModes.fixture';
import type { HouseMode } from '../../../services/houseModes';
import type { HaEntityStateMap } from '../../../types/ha';
import { SettingsHouseModesSection } from './SettingsHouseModesSection';
import { at } from '../../../test/must';

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const areas = [
  { area_id: 'hol_intrare', name: 'Hall' },
  { area_id: 'dormitor', name: 'Bedroom' },
];
const states: HaEntityStateMap = {
  'climate.acgree': { state: 'off', rawAttributes: { friendly_name: 'AC Gree' } },
  'script.plecare': { state: 'off', rawAttributes: { friendly_name: 'Leaving' } },
  'lock.usa': { state: 'locked', rawAttributes: { friendly_name: 'Front door' } },
  'person.andrei': { state: 'home', rawAttributes: { friendly_name: 'Andrei' } },
};

function setup(canEdit: boolean, respondToSet?: (message: Record<string, unknown>) => unknown) {
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    if (message.type === 'casaui/modes/get') return sampleHouseModesAnswer();
    if (message.type === 'casaui/modes/set') {
      return respondToSet
        ? respondToSet(message)
        : { status: 'saved', ...sampleHouseModesAnswer({ modes: message.modes, fingerprint: 'b'.repeat(64), revision: 4 }) };
    }
    return null;
  });
  render(<SettingsHouseModesSection callApi={callApi} connected canEdit={canEdit} areas={areas} states={states} />, {
    wrapper: I18nProvider,
  });
  return callApi;
}

function lastSet(callApi: ReturnType<typeof setup>) {
  const call = callApi.mock.calls.map(([message]) => message).filter((message) => message.type === 'casaui/modes/set').at(-1);
  return call as { modes: HouseMode[]; expected_fingerprint: string } | undefined;
}

describe('SettingsHouseModesSection', () => {
  it('shows a member what each mode does, without editing', async () => {
    setup(false);
    expect(await screen.findByText('Only an administrator can change the modes. You switch them with the buttons on Home.')).toBeTruthy();
    expect(screen.getAllByText('Turns off all lights')).toHaveLength(2);
    expect(screen.getByText('Sets AC Gree: Heat, 21.5°')).toBeTruthy();
    expect(screen.getByText('10 minutes after everyone has left')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Edit the/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a mode' })).toBeNull();
  });

  it('lets an administrator rename a mode and saves on the fingerprint it started from', async () => {
    const callApi = setup(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the Plecat mode' }));
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Plecat de acasă' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastSet(callApi)).toBeTruthy());
    const message = lastSet(callApi)!;
    expect(message.expected_fingerprint).toBe(SAMPLE_HOUSE_MODES_FINGERPRINT);
    expect(message.modes.map((mode) => mode.name)).toEqual(['Acasă', 'Plecat de acasă', 'Noapte', 'Vacanță']);
    expect(await screen.findByRole('button', { name: 'Edit the Plecat de acasă mode' })).toBeTruthy();
  });

  it('adds a lights action and a trigger, and will not save a name another mode has', async () => {
    const callApi = setup(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the Vacanță mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lights' }));
    expect(screen.getAllByRole('heading', { name: 'Lights' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('switch', { name: 'At a set time' }));
    expect(screen.getByLabelText('Time')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'acasă' } });
    expect(screen.getByText('Another mode already has this name.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Vacanță' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastSet(callApi)).toBeTruthy());
    const vacation = at(lastSet(callApi)!.modes, 3);
    expect(vacation.actions.at(-1)).toEqual({ kind: 'lights', power: 'off', scope: 'all', targets: [], brightness: null });
    expect(vacation.triggers.time).toBe('22:00');
  });

  it('loads the newer modes after a conflict and says so', async () => {
    const newer = sampleHouseModesAnswer({ fingerprint: 'c'.repeat(64) });
    setup(true, () => ({ status: 'conflict', ...newer }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the Acasă mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Media' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Another device changed the modes. Here is the new version: make your change again.')).toBeTruthy();
    // The editor is back on the stored mode: the added action is gone.
    expect(screen.queryByRole('heading', { name: 'Media' })).toBeNull();
  });

  it('adds a new mode with a free name', async () => {
    const callApi = setup(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a mode' }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('New mode');
    const region = screen.getByRole('region', { name: 'Saving the mode' });
    fireEvent.click(within(region).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastSet(callApi)?.modes.at(-1)).toMatchObject({ id: 'new_mode', name: 'New mode', actions: [] }));
  });

  it('flags an unlock an older release saved, and saves once it locks instead', async () => {
    const legacyModes = sampleHouseModesAnswer().modes.map((mode) =>
      mode.id === 'vacation'
        ? { ...mode, actions: [{ kind: 'locks', command: 'unlock', scope: 'entities', targets: ['lock.usa'] }] }
        : mode,
    );
    const callApi = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === 'casaui/modes/get') return sampleHouseModesAnswer({ modes: legacyModes });
      return { status: 'saved', ...sampleHouseModesAnswer({ modes: message.modes, fingerprint: 'd'.repeat(64) }) };
    });
    render(<SettingsHouseModesSection callApi={callApi} connected canEdit areas={areas} states={states} />, { wrapper: I18nProvider });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the Vacanță mode' }));
    expect(screen.getByText('Modes no longer unlock: this action is skipped. Delete it or make it lock.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Vacanță lungă' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lock instead' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastSet(callApi as unknown as ReturnType<typeof setup>)?.modes[3]?.actions[0]).toMatchObject({ command: 'lock' }));
  });

  it('explains an integration without modes', async () => {
    const callApi = vi.fn(async () => {
      throw new Error('Unknown command.');
    });
    render(<SettingsHouseModesSection callApi={callApi} connected canEdit areas={areas} states={states} />, { wrapper: I18nProvider });
    expect(await screen.findByText('The Casa UI integration on this Home Assistant has no modes yet. Update it to use them.')).toBeTruthy();
  });
});
