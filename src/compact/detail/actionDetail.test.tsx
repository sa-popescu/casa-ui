// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../../i18n/I18nProvider';
import { COMMAND_FEEDBACK_ATTRIBUTE_KEY } from '../../components/dashboard/mainboard/commandFeedbackModel';
import type { HaEntityStateMap } from '../../types/ha';
import { ActionDetail } from './ActionDetail';

const renderLocalized = (node: ReactElement) => render(node, { wrapper: I18nProvider });

beforeEach(() => window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const button = 'button.hidroelectrica_8001316650_trimite_index_energie_electrica';
const helper = 'input_number.hidroelectrica_8001316650_index_energie_electrica';

function meterStates(windowState: string, withHelper = true): HaEntityStateMap {
  return {
    [button]: { state: 'unknown', rawAttributes: {} },
    'sensor.hidroelectrica_8001316650_index_energie_electrica': { state: '6528', rawAttributes: { unit_of_measurement: 'kWh' } },
    'sensor.hidroelectrica_8001316650_citire_permisa': {
      state: windowState,
      rawAttributes: { 'Perioadă transmitere index': '22/12/2026 — 26/12/2026' },
    },
    ...(withHelper ? { [helper]: { state: '6528.0', rawAttributes: { unit_of_measurement: 'kWh' } } } : {}),
  };
}

describe('ActionDetail', () => {
  it('shows Home Assistant’s own reason when it refuses a button', async () => {
    const onRun = vi.fn(async () => false);
    const entity = {
      state: 'unknown',
      rawAttributes: {
        [COMMAND_FEEDBACK_ATTRIBUTE_KEY]: { state: 'failed', failure: 'service_error', errorMessage: 'Reading window closed', updatedAt: 1 },
      },
    };
    renderLocalized(<ActionDetail entityId="button.reboot" entity={entity} name="Reboot" commands={{ onRun, onStop: vi.fn() }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Press' }));
    await waitFor(() => expect(screen.getByText('Home Assistant refused it: Reading window closed')).toBeTruthy());
  });

  it('holds the send-index button while the reading window is closed and says when it opens', () => {
    const states = meterStates('Nu');
    renderLocalized(<ActionDetail entityId={button} entity={states[button]!} name="Index" commands={{ onRun: vi.fn(), onStop: vi.fn() }} states={states} />);
    expect((screen.getByRole('button', { name: 'Send index' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/between 22\/12\/2026 — 26\/12\/2026/)).toBeTruthy();
  });

  it('stores the typed index in the helper, then presses', async () => {
    const states = meterStates('Da');
    const onSetValue = vi.fn(async () => true);
    const onRun = vi.fn(async () => true);
    renderLocalized(<ActionDetail entityId={button} entity={states[button]!} name="Index" commands={{ onRun, onStop: vi.fn(), onSetValue }} states={states} />);
    fireEvent.change(screen.getByLabelText('Meter index to send'), { target: { value: '6750' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send index' }));
    await waitFor(() => expect(onRun).toHaveBeenCalled());
    expect(onSetValue).toHaveBeenCalledWith(helper, 6750);
  });

  it('refuses an index below the last accepted one', () => {
    const states = meterStates('Da');
    const onRun = vi.fn(async () => true);
    renderLocalized(<ActionDetail entityId={button} entity={states[button]!} name="Index" commands={{ onRun, onStop: vi.fn(), onSetValue: vi.fn(async () => true) }} states={states} />);
    fireEvent.change(screen.getByLabelText('Meter index to send'), { target: { value: '6000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send index' }));
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.getByText(/lower than the last accepted one/)).toBeTruthy();
  });

  it('says the helper is missing instead of pressing', () => {
    const states = meterStates('Da', false);
    renderLocalized(<ActionDetail entityId={button} entity={states[button]!} name="Index" commands={{ onRun: vi.fn(), onStop: vi.fn() }} states={states} />);
    expect((screen.getByRole('button', { name: 'Send index' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(new RegExp(helper))).toBeTruthy();
  });
});
