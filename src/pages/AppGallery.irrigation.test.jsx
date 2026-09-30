import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppGallery } from './AppGallery';
import {
  HA_APP_CONFIGURATIONS_KEY,
  IRRIGATION_CONFIGURATION_CACHE_KEY,
} from '../services/haAppConfigurationsRepository';

/**
 * The app ships no zones and no entity ids, so a test that needs a configured
 * installation states one instead of leaning on a seed.
 */
function storeIrrigationConfiguration(config) {
  window.localStorage.setItem(IRRIGATION_CONFIGURATION_CACHE_KEY, JSON.stringify(config));
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/appgallery/irrigation');
});

afterEach(() => cleanup());

describe('Irrigation App Library configuration', () => {
  it('shows the house configuration only to authorized editors and confirms it through HA', async () => {
    let stored = null;
    const onCallApi = vi.fn(async (message) => {
      if (message.type === 'frontend/get_system_data') return { value: stored };
      if (message.type === 'frontend/set_system_data') {
        stored = message.value;
        return null;
      }
      return null;
    });
    const onNotify = vi.fn();

    storeIrrigationConfiguration({
      zones: [{ id: 'north-lawn', name: 'North lawn', entityId: 'switch.irrigation_north_lawn' }],
    });

    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation"
        canConfigureApps
        currentUserId="owner-1"
        haConnected
        haEntityIds={[
          'binary_sensor.rain_sensor',
          'weather.home',
          'sensor.soil_moisture',
          'switch.irrigation_north_lawn',
        ]}
        onCallApi={onCallApi}
        onNotify={onNotify}
      />,
    );

    await waitFor(() => expect(onCallApi).toHaveBeenCalledWith(
      { type: 'frontend/get_system_data', key: HA_APP_CONFIGURATIONS_KEY },
      { reportError: false, throwOnError: true },
    ));
    fireEvent.click(screen.getAllByRole('button', { name: 'Zones', exact: true })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Manage irrigation zones' }));
    expect(screen.getByRole('heading', { name: 'Manage zones' })).toBeTruthy();
    expect(screen.getAllByRole('navigation', { name: 'Smart Irrigation navigation' })).toHaveLength(1);

    fireEvent.change(screen.getAllByLabelText('Name')[0], { target: { value: 'Shared lawn' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Overview' })[0]);
    expect(screen.queryByText('Shared lawn')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Zones', exact: true })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Manage irrigation zones' }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Save zones' })[0]);
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(
      'success',
      'Irrigation configuration saved for the whole home.',
    ));
    expect(stored).toMatchObject({
      schema: 'casaui-app-configurations',
      revision: 1,
      updatedByUserId: 'owner-1',
      apps: { irrigation: expect.any(Object) },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Overview' })[0]);
    expect(screen.getAllByText('Shared lawn').length).toBeGreaterThan(0);
  });

  it('does not expose configuration navigation to a limited user', () => {
    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation"
        canConfigureApps={false}
        currentUserId="limited-1"
        haConnected={false}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage irrigation zones' })).toBeNull();
  });

  it('resolves irrigation nested routes and keeps protected settings fail-closed', () => {
    const { rerender } = render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/calendar"
        canConfigureApps
        currentUserId="owner-1"
        haConnected={false}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Irrigation calendar' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Calendar' }).some((button) => button.getAttribute('aria-current') === 'page')).toBe(true);

    rerender(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/zones/manage"
        canConfigureApps
        currentUserId="owner-1"
        haConnected={false}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Manage zones' })).toBeTruthy();

    rerender(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/settings"
        canConfigureApps={false}
        currentUserId="limited-1"
        haConnected={false}
      />,
    );

    expect(screen.getByRole('heading', { name: 'No zone connected yet' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Irrigation settings' })).toBeNull();
  });

  it('loads real Home Assistant history only when the consumption route is opened', async () => {
    const onCallApi = vi.fn(async (message) => {
      if (message.type === 'frontend/get_system_data') return null;
      if (message.type === 'history/history_during_period') {
        return [[
          { entity_id: 'sensor.irrigation_water_usage_l', state: '100', last_changed: '2026-08-20T08:00:00Z' },
          { entity_id: 'sensor.irrigation_water_usage_l', state: '125', last_changed: '2026-08-21T08:00:00Z' },
        ]];
      }
      return null;
    });

    storeIrrigationConfiguration({
      waterUsageEntityId: 'sensor.irrigation_water_usage_l',
      zones: [],
    });

    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/consumption"
        runtimeMode="real"
        canConfigureApps
        currentUserId="owner-1"
        haConnected
        haStates={{
          'sensor.irrigation_water_usage_l': {
            state: '125',
            rawAttributes: { unit_of_measurement: 'L', state_class: 'total_increasing' },
          },
        }}
        haEntityIds={['sensor.irrigation_water_usage_l']}
        onCallApi={onCallApi}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Irrigation usage' })).toBeTruthy();
    await waitFor(() => expect(onCallApi).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'history/history_during_period',
        entity_ids: ['sensor.irrigation_water_usage_l'],
      }),
      { reportError: false },
    ));
    await waitFor(() => expect(screen.getByLabelText('Irrigation usage chart')).toBeTruthy());
    expect(screen.getByText('Home Assistant history')).toBeTruthy();
  });

  it('caches each consumption period and reuses it when the user goes back', async () => {
    const onCallApi = vi.fn(async (message) => {
      if (message.type === 'frontend/get_system_data') return null;
      if (message.type === 'history/history_during_period') {
        return {
          'sensor.irrigation_water_usage_l': [
            { s: '100', lu: 1787817600 },
            { s: '140', lu: 1787821200 },
          ],
        };
      }
      return null;
    });

    storeIrrigationConfiguration({
      waterUsageEntityId: 'sensor.irrigation_water_usage_l',
      zones: [],
    });

    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/consumption"
        runtimeMode="real"
        canConfigureApps
        currentUserId="owner-1"
        haConnected
        haStates={{
          'sensor.irrigation_water_usage_l': {
            state: '140',
            rawAttributes: { unit_of_measurement: 'L', state_class: 'total_increasing' },
          },
        }}
        haEntityIds={['sensor.irrigation_water_usage_l']}
        onCallApi={onCallApi}
      />,
    );

    await waitFor(() => expect(screen.getByLabelText('Irrigation usage chart')).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: '30 days' }));
    await waitFor(() => expect(onCallApi.mock.calls.filter(([message]) => message.type === 'history/history_during_period')).toHaveLength(2));
    await waitFor(() => expect(screen.getByLabelText('Irrigation usage chart')).toBeTruthy());

    fireEvent.click(screen.getByRole('radio', { name: '7 days' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: '7 days' }).getAttribute('aria-checked')).toBe('true'));
    expect(onCallApi.mock.calls.filter(([message]) => message.type === 'history/history_during_period')).toHaveLength(2);
  });
});

describe('Irrigation first run on a home with no irrigation', () => {
  const SEEDED_ZONE_NAMES = ['Prato Nord', 'Aiuole Ingresso', 'Orto Smart', 'Siepe Perimetrale'];

  it('shows the first-run state instead of the zones the app used to invent', () => {
    const onNavigate = vi.fn();

    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/zones"
        canConfigureApps
        currentUserId="owner-1"
        haConnected
        haStates={{}}
        haEntityIds={[]}
        onNavigate={onNavigate}
      />,
    );

    SEEDED_ZONE_NAMES.forEach((name) => {
      expect(document.body.textContent).not.toContain(name);
    });
    expect(document.body.textContent).not.toContain('In corso');
    expect(document.body.textContent).not.toMatch(/\b33\b/);

    expect(screen.getAllByTestId('irrigation-zones-empty').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No irrigation zones yet').length).toBeGreaterThan(0);
    expect(
      screen.getAllByText('Each zone needs one valve or switch entity from Home Assistant. Add the first zone and pick the entity that opens it.').length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Add the first zone' })[0]);
    expect(onNavigate).toHaveBeenCalledWith('/appgallery/irrigation/zones/manage');
  });

  it('reports no reading for temperature, humidity and soil moisture', () => {
    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation"
        canConfigureApps
        currentUserId="owner-1"
        haConnected
        haStates={{}}
        haEntityIds={[]}
      />,
    );

    expect(document.body.textContent).not.toContain('88%');
    expect(document.body.textContent).not.toContain('45%');
    expect(document.body.textContent).not.toContain('18.0');
    expect(screen.getAllByText('No soil sensor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No cycles scheduled').length).toBeGreaterThan(0);
  });

  it('hides the zone editor action from a user who cannot configure the app', () => {
    render(
      <AppGallery
        suppressBrowserNavigation
        navigationRoute="/appgallery/irrigation/zones"
        canConfigureApps={false}
        currentUserId="limited-1"
        haConnected={false}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Add the first zone' })).toBeNull();
    expect(screen.getAllByText('Only Owners and Admins can add zones.').length).toBeGreaterThan(0);
  });
});
