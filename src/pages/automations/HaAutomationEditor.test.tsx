// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HaAutomationEditor, isMissingConfigError } from './HaAutomationEditor';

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

  it('explains an automation kept outside automations.yaml instead of showing an error', async () => {
    // Home Assistant has the automation (it has an id) but its config route
    // only reads automations.yaml, so a package automation answers 404.
    const onCallRest = vi.fn(async () => {
      throw new Error('Resource not found');
    });
    render(
      <HaAutomationEditor
        automation={{ configId: 'tv_tivimate_off', name: 'TV off', entityId: 'automation.tv_tivimate_off' }}
        canWrite
        writeBlockedReason={null}
        onCallRest={onCallRest as never}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(await screen.findByTestId('ha-automation-yaml-only')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByRole('link', { name: 'View in Home Assistant' }).getAttribute('href')).toBe(
      '/config/automation/show/automation.tv_tivimate_off',
    );
  });

  it('still reports other failures as errors', async () => {
    const onCallRest = vi.fn(async () => {
      throw new Error('Unauthorized');
    });
    render(
      <HaAutomationEditor
        automation={{ configId: '1752855524795', name: 'Kitchen light' }}
        canWrite
        writeBlockedReason={null}
        onCallRest={onCallRest as never}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('Unauthorized');
  });
});

describe('HaAutomationEditor with a YAML automation', () => {
  function renderYaml(callApi: (message: Record<string, unknown>) => Promise<unknown>, configId: string | null = 'tv_off') {
    let moved = false;
    const onCallRest = vi.fn(async (method: string, path: string) => {
      if (method === 'GET' && moved && path.endsWith('/1764600000000')) return { ...CONFIG, id: '1764600000000', alias: 'TV off' };
      throw new Error('Resource not found');
    });
    const onCallApi = vi.fn(async (message: Record<string, unknown>) => {
      const answer = await callApi(message);
      if (message.type === 'casaui/ha/automation_move') moved = true;
      return answer;
    });
    const onSaved = vi.fn();
    render(
      <HaAutomationEditor
        automation={{ configId, name: 'TV off', entityId: 'automation.tv_off' }}
        canWrite
        writeBlockedReason={null}
        onCallRest={onCallRest as never}
        onCallApi={onCallApi as never}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    return { onCallRest, onCallApi, onSaved };
  }

  it('says where it is kept, moves it into automations.yaml and then edits it', async () => {
    const { onCallApi, onSaved } = renderYaml(async (message) =>
      message.type === 'casaui/ha/automation_source'
        ? { movable: true, reason: null, file: 'packages/tv.yaml', line: 3 }
        : { id: '1764600000000', entity_id: 'automation.tv_off', file: 'packages/tv.yaml', backup: '.casaui/automation_backups/x' },
    );
    expect(await screen.findByText(/packages\/tv\.yaml, line 3/)).toBeTruthy();
    expect(onCallApi).toHaveBeenCalledWith(
      { type: 'casaui/ha/automation_source', entity_id: 'automation.tv_off' },
      { reportError: false, throwOnError: true },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Move to automations.yaml' }));
    expect(await screen.findByDisplayValue('TV off')).toBeTruthy();
    expect(onCallApi).toHaveBeenCalledWith(
      { type: 'casaui/ha/automation_move', entity_id: 'automation.tv_off' },
      { reportError: false, throwOnError: true },
    );
    expect(onSaved).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Home Assistant/ }).getAttribute('href')).toBe('/config/automation/edit/1764600000000');
  });

  it('goes straight to the move for an automation without an id', async () => {
    const { onCallRest } = renderYaml(async () => ({ movable: true, reason: null, file: 'automations/tv.yaml', line: 1 }), null);
    expect(await screen.findByRole('button', { name: 'Move to automations.yaml' })).toBeTruthy();
    expect(onCallRest).not.toHaveBeenCalled();
  });

  it('says why one cannot be moved', async () => {
    renderYaml(async () => ({ movable: false, reason: 'uses_tags', file: 'packages/tv.yaml', line: 3 }));
    expect(await screen.findByText(/uses !secret/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move to automations.yaml' })).toBeNull();
  });

  it('says so when the move was undone', async () => {
    renderYaml(async (message) => {
      if (message.type === 'casaui/ha/automation_source') return { movable: true, reason: null, file: 'packages/tv.yaml', line: 3 };
      throw new Error('rolled_back');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Move to automations.yaml' }));
    expect((await screen.findByRole('alert')).textContent).toContain('put both files back');
  });
});

describe('isMissingConfigError', () => {
  it('recognises Home Assistant’s 404 on either transport', () => {
    expect(isMissingConfigError(new Error('Resource not found'))).toBe(true);
    expect(isMissingConfigError(new Error('HTTP 404'))).toBe(true);
    expect(isMissingConfigError(new Error('HTTP 401'))).toBe(false);
    expect(isMissingConfigError(new Error('Message malformed: extra keys'))).toBe(false);
  });
});
