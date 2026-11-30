import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationsBuilder } from './AutomationsBuilder';
import { STORAGE_KEY } from './automations/records/savedRecords';
import { AUTOMATIONS_BUILDER_APP_ID } from './automations/automationRecordsStore';
import {
  APP_CONFIGURATIONS_SCHEMA,
  APP_CONFIGURATIONS_VERSION,
} from '../services/haAppConfigurationsRepository';
import { createFakeSharedDocumentServer } from '../services/haSharedDocuments.fixture';

const CONFIG_PREFIX = 'config/automation/config/';

const HA_STATES = {
  'binary_sensor.hol_intrare_miscare': {
    state: 'off',
    rawAttributes: { friendly_name: 'Hol intrare miscare' },
  },
  'light.sufragerie': {
    state: 'off',
    rawAttributes: { friendly_name: 'Sufragerie' },
  },
  'automation.hall_light_m1a2b3': {
    state: 'on',
    rawAttributes: {
      friendly_name: 'Hall light',
      id: 'hall_light_m1a2b3',
      last_triggered: '2026-09-08T20:15:00+00:00',
    },
  },
};

// A builder record as another device shared it, for the automation above.
const HALL_RECORD = {
  id: 'aut-hall',
  name: 'Hall light',
  event: { id: 'ha-event-binary_sensor.hol_intrare_miscare', label: 'Hol intrare miscare moves', triggerType: 'state' },
  action: { id: 'ha-action-light.sufragerie', label: 'Turn on Sufragerie', serviceDomain: 'light', serviceName: 'turn_on' },
  conditions: [],
  conditionLogic: 'and',
  showCondition: false,
  updatedAt: 1000,
  createdAt: 1000,
  haConfigId: 'hall_light_m1a2b3',
};

// The Casa UI integration's shared app configurations, kept in memory.
function fakeSystemData(records = null) {
  const server = createFakeSharedDocumentServer({
    app_configurations: records
      ? {
          schema: APP_CONFIGURATIONS_SCHEMA,
          version: APP_CONFIGURATIONS_VERSION,
          revision: 1,
          updatedAt: new Date().toISOString(),
          updatedByUserId: 'someone',
          apps: { [AUTOMATIONS_BUILDER_APP_ID]: { records, deleted: {} } },
        }
      : null,
  });
  const state = {
    get document() {
      return server.value('app_configurations');
    },
  };
  const callApi = vi.fn(async (message) => {
    const answer = server.handle(message);
    if (answer !== null) return answer;
    throw new Error('unknown command');
  });
  const shared = () => state.document?.apps[AUTOMATIONS_BUILDER_APP_ID];
  return { state, callApi, shared };
}

function renderWorkspace(overrides = {}) {
  const systemData = overrides.systemData ?? fakeSystemData();
  const props = {
    haStates: HA_STATES,
    haStatus: 'connected',
    canManageAutomations: true,
    automationConfigChannelAvailable: true,
    currentUserId: 'admin-id',
    onCallService: vi.fn().mockResolvedValue(true),
    onCallRest: vi.fn().mockResolvedValue({ result: 'ok' }),
    onCallApi: systemData.callApi,
    ...overrides,
  };
  delete props.systemData;
  const view = render(<AutomationsBuilder {...props} />);
  return { ...props, systemData, rerender: (next) => view.rerender(<AutomationsBuilder {...props} {...next} />) };
}

function composeAutomation() {
  fireEvent.click(screen.getByRole('button', { name: '[ Select trigger ]' }));
  fireEvent.click(screen.getByRole('button', { name: /Hol intrare miscare turns on/i }));
  fireEvent.click(screen.getByRole('button', { name: '[ Select action ]' }));
  fireEvent.click(screen.getByRole('button', { name: /Turn on Sufragerie/i }));
}

const openBuilder = () => fireEvent.click(screen.getByRole('button', { name: 'New automation' }));
const saveButton = () => screen.getByRole('button', { name: 'Save to Home Assistant' });
const list = () => screen.getByRole('list', { name: 'Automations' });

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  // vitest.config.ts sets globals: false, so auto-cleanup never registers.
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('automations workspace', () => {
  it('lists the existing automations first and opens the builder in a sheet', () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { level: 1, name: 'Automations' })).toBeTruthy();
    expect(within(list()).getByText('Hall light')).toBeTruthy();
    // No builder on the page until it is asked for.
    expect(screen.queryByRole('dialog')).toBeNull();

    const search = screen.getByPlaceholderText('Search name, entity or text...');
    fireEvent.change(search, { target: { value: 'nothing matches this' } });
    expect(screen.getByText('No automation matches these filters.')).toBeTruthy();

    openBuilder();
    const sheet = screen.getByRole('dialog', { name: 'New automation' });
    // Actions come only from entities this home has; there are no invented
    // suggestions left to fill an empty "suggested" tab with.
    fireEvent.click(within(sheet).getByRole('button', { name: '[ Select action ]' }));
    // An entity is offered once per thing it can do.
    expect(screen.getByText('Turn on Sufragerie')).toBeTruthy();
    expect(screen.getByText('Turn off Sufragerie')).toBeTruthy();
    expect(screen.queryByText(/Suggested \(action\)/)).toBeNull();
  });

  it('creates through the config route, shares the record and shows the automation once', async () => {
    const workspace = renderWorkspace();
    openBuilder();
    composeAutomation();
    fireEvent.click(saveButton());

    await waitFor(() => expect(workspace.onCallRest).toHaveBeenCalledTimes(1));
    const [method, path, payload] = workspace.onCallRest.mock.calls[0];
    expect(method).toBe('POST');
    expect(path.startsWith(CONFIG_PREFIX)).toBe(true);
    const configId = path.slice(CONFIG_PREFIX.length);
    expect(configId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(payload.trigger).toEqual([
      { trigger: 'state', entity_id: 'binary_sensor.hol_intrare_miscare', to: 'on' },
    ]);
    expect(payload.action).toEqual([
      { action: 'light.turn_on', target: { entity_id: 'light.sufragerie' } },
    ]);
    // Home Assistant reloads the automation in the post-write hook of the
    // config view, so the workspace must not fire automation.reload itself.
    expect(workspace.onCallService).not.toHaveBeenCalled();

    // The record goes to Home Assistant's shared configuration, definition
    // only: nothing about the automation's live state is stored.
    await waitFor(() => expect(workspace.systemData.shared()?.records).toHaveLength(1));
    const shared = workspace.systemData.shared().records[0];
    expect(shared.haConfigId).toBe(configId);
    expect(shared).not.toHaveProperty('linkedHaState');
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY))).toHaveLength(1);
    // The sheet closed; the automation waits for Home Assistant's state.
    expect(screen.queryByRole('dialog', { name: 'New automation' })).toBeNull();
    await screen.findByText('Waiting for the sync from Home Assistant...');

    // Once Home Assistant reports it, it is one row, not two.
    workspace.rerender({
      haStates: {
        ...HA_STATES,
        'automation.new_one': {
          state: 'on',
          rawAttributes: { friendly_name: payload.alias, id: configId },
        },
      },
    });
    expect(within(list()).getAllByText(payload.alias)).toHaveLength(1);
    expect(within(list()).getAllByRole('listitem')).toHaveLength(2);

    fireEvent.click(within(list()).getByRole('button', { name: 'Delete on Home Assistant' }));
    // Deleting is irreversible, so the button only opens the confirmation and
    // nothing reaches Home Assistant until it is confirmed.
    const confirmation = await screen.findByRole('dialog', { name: `Delete ${payload.alias}?` });
    expect(workspace.onCallRest).toHaveBeenCalledTimes(1);
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(workspace.onCallRest).toHaveBeenCalledTimes(2));
    expect(workspace.onCallRest.mock.calls[1][0]).toBe('DELETE');
    expect(workspace.onCallRest.mock.calls[1][1]).toBe(path);
    await waitFor(() => expect(workspace.systemData.shared()?.records).toHaveLength(0));
    expect(workspace.systemData.shared().deleted[shared.id]).toBeGreaterThan(0);
  }, 20_000);

  it('shows an automation made on another device once, and lets it be edited', async () => {
    const systemData = fakeSystemData([HALL_RECORD]);
    renderWorkspace({ systemData });

    await within(list()).findByText('Casa UI');
    expect(within(list()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list()).getByText('When Hol intrare miscare moves, then Turn on Sufragerie')).toBeTruthy();

    fireEvent.click(within(list()).getByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit automation' });
    expect(within(sheet).getByDisplayValue('Hall light')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Update on Home Assistant' })).toBeTruthy();
  });

  it('writes days of the week and a window of the day as Home Assistant time conditions', async () => {
    const workspace = renderWorkspace();
    openBuilder();
    composeAutomation();

    fireEvent.click(screen.getByRole('button', { name: 'Add "But only if..."' }));
    fireEvent.click(screen.getByRole('button', { name: /It is the weekend/ }));
    // Friday joins Saturday and Sunday; the label follows the days.
    fireEvent.click(screen.getByRole('button', { name: 'Friday' }));
    expect(screen.getByRole('button', { name: 'Friday' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('The day is Friday, Saturday, Sunday')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Add "But only if..."' }).at(-1));
    fireEvent.click(screen.getByRole('button', { name: /The time is between 22:00 and 06:00/ }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '21:30' } });

    fireEvent.click(saveButton());
    await waitFor(() => expect(workspace.onCallRest).toHaveBeenCalledTimes(1));
    const [, , payload] = workspace.onCallRest.mock.calls[0];
    expect(payload.condition).toEqual([
      { condition: 'time', weekday: ['fri', 'sat', 'sun'] },
      { condition: 'time', after: '21:30:00', before: '06:00:00' },
    ]);
  });

  it('runs several actions in order, each after its own wait', async () => {
    const workspace = renderWorkspace();
    openBuilder();
    composeAutomation();

    fireEvent.click(screen.getByRole('button', { name: 'Add another action' }));
    fireEvent.click(screen.getByRole('button', { name: /Turn off Sufragerie/i }));
    // The second action's own "After...": the first one is the first link.
    fireEvent.click(screen.getAllByRole('button', { name: 'Add "After..."' }).at(-1));
    fireEvent.change(screen.getAllByLabelText('After').at(-1), { target: { value: '120' } });

    fireEvent.click(saveButton());
    await waitFor(() => expect(workspace.onCallRest).toHaveBeenCalledTimes(1));
    const [, , payload] = workspace.onCallRest.mock.calls[0];
    expect(payload.action).toEqual([
      { action: 'light.turn_on', target: { entity_id: 'light.sufragerie' } },
      { delay: '00:02:00' },
      { action: 'light.turn_off', target: { entity_id: 'light.sufragerie' } },
    ]);
  });

  it('keeps no record when the write fails, and says why', async () => {
    const onCallRest = vi.fn().mockRejectedValue(new Error('Message malformed: bad trigger'));
    const workspace = renderWorkspace({ onCallRest });
    openBuilder();
    composeAutomation();
    fireEvent.click(saveButton());

    await screen.findByText(/Message malformed: bad trigger/);
    expect(screen.getByRole('dialog', { name: 'New automation' })).toBeTruthy();
    expect(workspace.systemData.shared()).toBeUndefined();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  }, 20_000);

  it('tells a household member they can read but not write', async () => {
    const workspace = renderWorkspace({ canManageAutomations: false, currentUserId: 'member-id' });

    expect(
      screen.getByText(/You can see and run the automations. Only a Home Assistant administrator/),
    ).toBeTruthy();
    openBuilder();
    expect(
      screen.getByText(/Creating, editing and deleting automations needs a Home Assistant administrator/),
    ).toBeTruthy();
    composeAutomation();
    expect(saveButton().disabled).toBe(true);
    expect(workspace.onCallRest).not.toHaveBeenCalled();
    await waitFor(() => expect(workspace.onCallApi).toHaveBeenCalled());
    expect(
      workspace.onCallApi.mock.calls.some(([message]) => message.type === 'casaui/config/set'),
    ).toBe(false);
  });

  it('says so when the installed panel bridge has no automation config channel', () => {
    renderWorkspace({ automationConfigChannelAvailable: false });

    openBuilder();
    expect(screen.getByText(/does not offer the automation configuration channel/)).toBeTruthy();
    composeAutomation();
    expect(saveButton().disabled).toBe(true);
  });

  it('switches and runs an automation through Home Assistant only', async () => {
    const workspace = renderWorkspace();
    fireEvent.click(within(list()).getByRole('switch', { name: 'Hall light' }));
    await waitFor(() =>
      expect(workspace.onCallService).toHaveBeenCalledWith('automation', 'turn_off', {
        entity_id: 'automation.hall_light_m1a2b3',
      }),
    );
    // The row is busy until Home Assistant has answered the switch.
    await waitFor(() => expect(within(list()).getByRole('button', { name: 'Run' }).disabled).toBe(false));
    fireEvent.click(within(list()).getByRole('button', { name: 'Run' }));
    await waitFor(() =>
      expect(workspace.onCallService).toHaveBeenCalledWith('automation', 'trigger', {
        entity_id: 'automation.hall_light_m1a2b3',
        skip_condition: false,
      }),
    );
  });
});
