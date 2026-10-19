// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HaAutomationEditor } from './HaAutomationEditor';

afterEach(cleanup);

const CONFIG = {
  id: '1752855524795',
  alias: 'Kitchen light',
  mode: 'single',
  triggers: [{ trigger: 'state', entity_id: 'binary_sensor.kitchen_motion', to: 'on' }],
  conditions: [],
  actions: [{ action: 'light.turn_on', target: { entity_id: 'light.kitchen' } }],
};

function renderEditor(canWrite = true) {
  const onCallRest = vi.fn(async (method: string) => (method === 'GET' ? CONFIG : {}));
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(
    <HaAutomationEditor
      automation={{ configId: '1752855524795', name: 'Kitchen light' }}
      canWrite={canWrite}
      writeBlockedReason={canWrite ? null : 'Administrators only'}
      onCallRest={onCallRest as never}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  return { onCallRest, onSaved, onClose };
}

describe('HaAutomationEditor', () => {
  it('reads the automation, shows what it does, and saves the edits through Home Assistant', async () => {
    const { onCallRest, onSaved, onClose } = renderEditor();
    expect(onCallRest).toHaveBeenCalledWith('GET', 'config/automation/config/1752855524795');
    const name = await screen.findByDisplayValue('Kitchen light');
    expect(screen.getByText('state · binary_sensor.kitchen_motion · → on')).toBeTruthy();
    expect(screen.getByText('light.turn_on · light.kitchen')).toBeTruthy();

    fireEvent.change(name, { target: { value: 'Kitchen light at night' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onCallRest).toHaveBeenLastCalledWith('POST', 'config/automation/config/1752855524795', {
      ...CONFIG,
      alias: 'Kitchen light at night',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('says what is wrong with the JSON instead of sending it', async () => {
    const { onCallRest } = renderEditor();
    await screen.findByDisplayValue('Kitchen light');
    fireEvent.change(screen.getByRole('textbox', { name: 'Advanced editing (JSON)' }), { target: { value: '{ "triggers": [' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(onCallRest).toHaveBeenCalledTimes(1);
  });

  it('cannot save without the right to, and still offers Home Assistant’s editor', async () => {
    renderEditor(false);
    await screen.findByDisplayValue('Kitchen light');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Administrators only')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Home Assistant/ }).getAttribute('href')).toBe('/config/automation/edit/1752855524795');
  });
});
