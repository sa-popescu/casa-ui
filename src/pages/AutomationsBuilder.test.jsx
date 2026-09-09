import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationsBuilder } from './AutomationsBuilder';
import { STORAGE_KEY } from './automations/utils';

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

function renderWorkspace(overrides = {}) {
  const props = {
    haStates: HA_STATES,
    haStatus: 'connected',
    canManageAutomations: true,
    automationConfigChannelAvailable: true,
    onCallService: vi.fn().mockResolvedValue(true),
    onCallRest: vi.fn().mockResolvedValue({ result: 'ok' }),
    ...overrides,
  };
  render(<AutomationsBuilder {...props} />);
  return props;
}

function composeAutomation() {
  fireEvent.click(screen.getByRole('button', { name: '[ Select trigger ]' }));
  fireEvent.click(screen.getByRole('button', { name: /Hol intrare miscare/i }));
  fireEvent.click(screen.getByRole('button', { name: '[ Select action ]' }));
  fireEvent.click(screen.getByRole('button', { name: /Sufragerie/i }));
}

const saveButton = () => screen.getByRole('button', { name: 'Save to Home Assistant' });

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  // vitest.config.ts sets globals: false, so auto-cleanup never registers.
  cleanup();
  window.localStorage.clear();
});

describe('automations workspace', () => {
  it('renders the live workspace, its Home Assistant list and its search', () => {
    renderWorkspace();

    expect(screen.getByRole('heading', { name: 'Automation builder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New automation' })).toBeTruthy();
    expect(screen.queryByText('This page is evolving')).toBeNull();

    const haPanel = screen.getByText('Home Assistant automations').closest('section');
    expect(within(haPanel).getByText('Hall light')).toBeTruthy();
    expect(within(haPanel).getByText(/automation\.hall_light_m1a2b3/)).toBeTruthy();

    const search = screen.getByPlaceholderText('Search name, entity or text...');
    fireEvent.change(search, { target: { value: 'nothing matches this' } });
    expect(screen.getByText('No automation.* entity available.')).toBeTruthy();

    // Actions come only from entities this home has; there are no invented
    // suggestions left to fill an empty "suggested" tab with.
    fireEvent.click(screen.getByRole('button', { name: '[ Select action ]' }));
    expect(screen.getByText('Sufragerie')).toBeTruthy();
    expect(screen.queryByText(/Suggested \(action\)/)).toBeNull();
  });

  it('creates, reports honestly and deletes through the automation config route', async () => {
    const props = renderWorkspace();
    composeAutomation();
    fireEvent.click(saveButton());

    await waitFor(() => expect(props.onCallRest).toHaveBeenCalledTimes(1));
    const [method, path, payload] = props.onCallRest.mock.calls[0];
    expect(method).toBe('POST');
    expect(path.startsWith(CONFIG_PREFIX)).toBe(true);
    expect(path.slice(CONFIG_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(payload.trigger).toEqual([
      { trigger: 'state', entity_id: 'binary_sensor.hol_intrare_miscare' },
    ]);
    expect(payload.action).toEqual([
      { action: 'light.turn_on', target: { entity_id: 'light.sufragerie' } },
    ]);
    // Home Assistant reloads the automation in the post-write hook of the
    // config view, so the workspace must not fire automation.reload itself.
    expect(props.onCallService).not.toHaveBeenCalled();

    // The automation is not in the state snapshot yet, so no status is claimed.
    await screen.findByText('Not confirmed yet');
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(stored).toHaveLength(1);
    expect(stored[0].linkedHaState).toBe(null);
    expect(stored[0].enabled).toBeUndefined();
    expect(stored[0].lastTriggeredAt).toBeUndefined();

    const savedPanel = screen.getByText('Automations created here').closest('section');
    const savedName = within(savedPanel).getByRole('heading', { level: 3 }).textContent;
    fireEvent.click(within(savedPanel).getByRole('button', { name: 'Delete on Home Assistant' }));

    // Deleting is irreversible, so the button only opens the confirmation and
    // nothing reaches Home Assistant until it names the automation and is
    // confirmed.
    const confirmation = await screen.findByRole('dialog');
    expect(within(confirmation).getByRole('heading').textContent).toBe(`Delete ${savedName}?`);
    expect(props.onCallRest).toHaveBeenCalledTimes(1);
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(props.onCallRest).toHaveBeenCalledTimes(2));
    expect(props.onCallRest.mock.calls[1][0]).toBe('DELETE');
    expect(props.onCallRest.mock.calls[1][1]).toBe(path);
    await waitFor(() => expect(window.localStorage.getItem(STORAGE_KEY)).toBe('[]'));
  }, 20_000);

  it('keeps no local row when the write fails, and says why', async () => {
    const onCallRest = vi.fn().mockRejectedValue(new Error('Message malformed: bad trigger'));
    renderWorkspace({ onCallRest });
    composeAutomation();
    fireEvent.click(saveButton());

    await screen.findByText(/Message malformed: bad trigger/);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('[]');
  }, 20_000);

  it('refuses to write for a household member who is not an administrator', () => {
    const props = renderWorkspace({ canManageAutomations: false });

    expect(
      screen.getByText(/Creating, editing and deleting automations needs a Home Assistant administrator/),
    ).toBeTruthy();
    composeAutomation();
    expect(saveButton().disabled).toBe(true);
    expect(props.onCallRest).not.toHaveBeenCalled();
  });

  it('says so when the installed panel bridge has no automation config channel', () => {
    renderWorkspace({ automationConfigChannelAvailable: false });

    expect(screen.getByText(/does not offer the automation configuration channel/)).toBeTruthy();
    composeAutomation();
    expect(saveButton().disabled).toBe(true);
  });
});
