import { cleanup, fireEvent, render as renderTestingLibrary, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n/I18nProvider';
import {
  DashboardSecurityProvider,
  createDashboardSecurityValue,
} from '../security/dashboardAccess';
import SettingsDashboard from './SettingsDashboard';

const render = (ui: ReactElement) => renderTestingLibrary(ui, { wrapper: I18nProvider });

beforeEach(() => {
  vi.stubGlobal('__APP_VERSION__', 'test');
  window.localStorage.clear();
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'it');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const security = createDashboardSecurityValue({
  haStatus: 'connected',
  user: { id: 'owner-1', isOwner: true },
});

const baseProps = {
  developerMode: false,
  haStatus: 'connected' as const,
  haError: null,
  haStates: {},
  haAreas: [],
  sections: [],
  widgets: [],
  houseMembers: [
    {
      id: 'person.mattia',
      name: 'Mattia',
      avatarUrl: '/avatars/mattia.jpg',
      isCurrent: true,
    },
  ],
  onDeveloperModeChange: vi.fn(),
  onDownloadBackup: vi.fn(),
  onRestoreBackup: vi.fn(async () => undefined),
  onResetAll: vi.fn(async () => undefined),
  onCallService: vi.fn(async () => true),
};

describe('SettingsDashboard', () => {
  it('renders the overview in English when selected on this device', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings" />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Home settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Home\b/ })).toBeTruthy();
  });

  it('uses a navigable bento overview for house settings', () => {
    const onNavigate = vi.fn();
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Impostazioni Casa' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Casa\b/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sistema/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Mattia' })).toBeTruthy();
    expect(screen.queryByText('Nessuna stanza configurata')).toBeNull();
    expect(screen.getByRole('button', { name: /^Casa\b/ }).parentElement?.className).toContain(
      'grid-cols-2',
    );

    fireEvent.click(screen.getByRole('button', { name: /^Casa\b/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/home');
  });

  it('opens administrative destinations as stable nested URLs', () => {
    const onNavigate = vi.fn();
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Persone e accessi/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/access');
  });

  it('opens the system page at the top after scrolling the settings overview', () => {
    const { container, rerender } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
        />
      </DashboardSecurityProvider>,
    );

    const overviewScroller = container.querySelector<HTMLElement>('.dashboard-page-scroll');
    expect(overviewScroller).toBeTruthy();
    overviewScroller!.scrollTop = 420;

    rerender(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/system"
        />
      </DashboardSecurityProvider>,
    );

    const systemScroller = container.querySelector<HTMLElement>('.dashboard-page-scroll');
    expect(systemScroller).toBeTruthy();
    expect(systemScroller).not.toBe(overviewScroller);
    expect(systemScroller?.scrollTop).toBe(0);
    expect(screen.getByRole('heading', { name: 'Stato del sistema' })).toBeTruthy();
  });

  it('opens shared alert preferences as a nested page', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Avvisi e attenzione/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/attention');

    rerender(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/attention"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Avvisi e attenzione' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Mostra il Centro Attenzione' })).toBeTruthy();
  });

  it('renders managed settings inside the routed page instead of opening a popup', () => {
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/access"
          managedSectionContent={<div>Contenuto membri incorporato</div>}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Persone e accessi' })).toBeTruthy();
    expect(screen.getByText('Contenuto membri incorporato')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the panel and sidebar preferences instead of falling through to system status', () => {
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/panel"
          managedSectionContent={<div>Preferenze del pannello</div>}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Pannello e barra laterale' })).toBeTruthy();
    expect(screen.getByText('Preferenze del pannello')).toBeTruthy();
  });

  it('renders the five-version layout history as a nested settings page', () => {
    const dashboard = {
      storageVersion: 14,
      sections: [],
      widgets: [],
      widgetTypeLayoutOverrides: {},
      widgetLayoutOverrides: {},
      responsiveLayouts: {},
    };
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/data/history"
          layoutRevisionHistoryStatus="ready"
          layoutRevisions={[{
            revision: 2,
            createdAt: '2026-08-05T10:00:00.000Z',
            createdByUserId: 'owner-1',
            source: 'edit',
            dashboard,
          }]}
          onRefreshLayoutRevisions={vi.fn(async () => true)}
          onRestoreLayoutRevision={vi.fn(async () => ({
            ok: true as const,
            savedAt: Date.now(),
            storageKey: 'test',
            bytes: 1,
          }))}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Versioni del layout' })).toBeTruthy();
    expect(screen.getByText('Versione 2')).toBeTruthy();
    expect(screen.getByText('Attuale')).toBeTruthy();
  });

  it('opens the complete entity catalogue from the house page', () => {
    const onNavigate = vi.fn();
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/home"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.queryByText('Membri')).toBeNull();
    expect(screen.queryByRole('button', { name: /Persone e accessi/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Entità / }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/entities');
  });

  it('keeps device health inside the house inventory', () => {
    const onNavigate = vi.fn();
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          haDeviceRegistry={[{ id: 'kitchen-light', name: 'Luce cucina' }]}
          navigationRoute="/settings/home"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Dispositivi / }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/devices');
  });

  it('downloads aggregate support diagnostics from Advanced settings', () => {
    const createObjectURL = vi.fn(() => 'blob:support-diagnostics');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/advanced"
        />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Scarica diagnostica' }));

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(anchorClick).toHaveBeenCalledOnce();
    expect(
      screen.getByText(/Diagnostica scaricata/),
    ).toBeTruthy();
  });

  it('shows the host readings from System Monitor and the network sensors, not add-on or sentinel values', async () => {
    const sensor = (state: string, unit?: string, attributes: Record<string, unknown> = {}) => ({
      state,
      unit,
      rawAttributes: { ...(unit ? { unit_of_measurement: unit } : {}), ...attributes },
    });
    const onCallHaApi = vi.fn(async () => ({
      'sensor.8_8_8_8_round_trip_time_average': [
        { s: '6.1', lu: 1 },
        { s: '7.4', lu: 2 },
      ],
    }));
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/system"
          onCallHaApi={onCallHaApi}
          haStates={{
            // Listed first on purpose: the old first-match picker showed 6% RAM.
            'sensor.music_assistant_server_beta_memory_percent': sensor('5.79', '%'),
            'sensor.music_assistant_server_beta_cpu_percent': sensor('0.04', '%'),
            'sensor.system_monitor_processor_use': sensor('2', '%'),
            'sensor.cpu_temp': sensor('43', '°C', { friendly_name: 'CPU Temp' }),
            'sensor.system_monitor_memory_usage': sensor('32.5', '%'),
            'sensor.system_monitor_memory_use': sensor('2585.7', 'MiB'),
            'sensor.system_monitor_memory_free': sensor('5366.7', 'MiB'),
            'sensor.system_monitor_load_1m': sensor('0.34'),
            'sensor.speedtest_ping': sensor('1800000', 'ms', { friendly_name: 'SpeedTest Ping' }),
            'sensor.speedtest_descarcare': sensor('47.74', 'Mbit/s', { friendly_name: 'SpeedTest Descărcare' }),
            'sensor.8_8_8_8_round_trip_time_average': sensor('6.178', 'ms'),
            'sensor.tp_link_router_external_ip': sensor('188.26.38.33'),
            'sensor.local_ip': sensor('192.168.0.50', undefined, { friendly_name: 'Local IP' }),
            'binary_sensor.rpi_power_status': sensor('off', undefined, { device_class: 'problem' }),
            'binary_sensor.zigbee_coordonator_oprit': sensor('off', undefined, { device_class: 'problem' }),
            'sensor.backup_backup_manager_state': sensor('idle', undefined, { device_class: 'enum' }),
          }}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByText('33%')).toBeTruthy();
    expect(screen.queryByText('6%')).toBeNull();
    expect(screen.getByText('43°')).toBeTruthy();
    expect(screen.getByText('2.5 GiB / 7.8 GiB')).toBeTruthy();
    expect(screen.getByText('0.34')).toBeTruthy();
    expect(screen.getByText('192.168.0.50')).toBeTruthy();
    expect(screen.getByText('IP pubblico')).toBeTruthy();
    expect(screen.getByText('188.26.38.33')).toBeTruthy();
    expect(screen.getByText('6.2 ms')).toBeTruthy();
    expect(screen.getByText('47.7 Mbit/s')).toBeTruthy();
    expect(screen.queryByText(/1800000/)).toBeNull();
    expect(screen.queryByText('idle')).toBeNull();
    expect(screen.getByText('Tensione regolare')).toBeTruthy();
    expect(screen.getByText('Coordinatore Zigbee')).toBeTruthy();
    expect(onCallHaApi).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'history/history_during_period',
        entity_ids: ['sensor.8_8_8_8_round_trip_time_average'],
      }),
      { reportError: false },
    );
    // The power buttons use the theme's danger token, readable on both themes.
    const restartHost = await screen.findByRole('button', { name: /Riavvia hardware/ });
    expect(restartHost.className).toContain('var(--ui-danger)');
    expect(restartHost.innerHTML).not.toContain('text-rose-100');
  });

  it('renders the routed support center with separate public and private channels', () => {
    const onNavigate = vi.fn();
    const createObjectURL = vi.fn(() => 'blob:support-diagnostics');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/support"
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Supporto e feedback' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Apri una segnalazione/ }).getAttribute('href'),
    ).toContain('bug_report.yml');
    expect(
      screen.getByRole('link', { name: /Proponi un’idea/ }).getAttribute('href'),
    ).toContain('/discussions/new?category=ideas');
    expect(
      screen.getByRole('link', { name: /Segnala in privato/ }).getAttribute('href'),
    ).toContain('/security/advisories/new');

    fireEvent.click(screen.getByRole('button', { name: 'Scarica diagnostica' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(screen.getByText(/non viene inviato automaticamente/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Profilo' }));
    expect(onNavigate).toHaveBeenCalledWith('/profile');
  });
});

describe('SettingsDashboard system maintenance access', () => {
  const householdMember = createDashboardSecurityValue({
    haStatus: 'connected',
    user: { id: 'member-1' },
  });
  const updateStates = {
    'update.zigbee2mqtt_update': {
      state: 'on',
      rawAttributes: {
        friendly_name: 'Zigbee2MQTT',
        installed_version: '2.1.0',
        latest_version: '2.2.0',
      },
    },
  };

  const renderSystemPage = (
    value: ReturnType<typeof createDashboardSecurityValue>,
    onCallService = vi.fn(async () => true),
  ) => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    render(
      <DashboardSecurityProvider value={value}>
        <SettingsDashboard
          {...baseProps}
          haStates={updateStates}
          navigationRoute="/settings/system"
          onCallService={onCallService}
        />
      </DashboardSecurityProvider>,
    );
    return onCallService;
  };

  it('shows a household member the readings but no install, backup or power action', () => {
    const onCallService = renderSystemPage(householdMember);

    // The pending update stays visible, read-only, with the reason.
    expect(screen.getByText('Zigbee2MQTT')).toBeTruthy();
    expect(screen.getByText('Only an administrator can install updates.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Update all/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Back up now/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Restart hardware/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Shut down system/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Restart Home Assistant/ })).toBeNull();
    // No empty Power card is left behind; refreshing the sensors stays available.
    expect(screen.queryByText('Critical zone · Power')).toBeNull();
    expect(screen.getByRole('button', { name: /Refresh sensors/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Update center/ }));
    const updates = within(screen.getByRole('dialog', { name: 'Update Center' }));
    expect(updates.getByText('Zigbee2MQTT')).toBeTruthy();
    expect(updates.getByText('Only an administrator can install updates.')).toBeTruthy();
    expect(updates.queryByRole('button', { name: /Zigbee2MQTT/ })).toBeNull();
    expect(updates.queryByRole('button', { name: /^Update$/ })).toBeNull();
    expect(updates.queryByRole('button', { name: /^Skip$/ })).toBeNull();
    expect(updates.queryByRole('button', { name: /Update all/ })).toBeNull();

    expect(onCallService).not.toHaveBeenCalled();
  });

  it('offers an administrator the update, backup and power actions', async () => {
    const onCallService = renderSystemPage(security);

    expect(screen.queryByText('Only an administrator can install updates.')).toBeNull();
    expect(screen.getByRole('button', { name: /Back up now/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Restart Home Assistant/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Shut down system/ })).toBeTruthy();

    // The power buttons ask for a second tap before they run.
    const restartHost = screen.getByRole('button', { name: /Restart hardware/ });
    fireEvent.click(restartHost);
    fireEvent.click(restartHost);
    expect(onCallService).toHaveBeenCalledWith('hassio', 'host_reboot', {});
    // Every action button waits while another action is running.
    await screen.findByText('Hardware restart started.');

    fireEvent.click(screen.getByRole('button', { name: /Update all \(1\)/ }));
    expect(onCallService).toHaveBeenCalledWith('update', 'install', {
      entity_id: 'update.zigbee2mqtt_update',
    });

    fireEvent.click(screen.getByRole('button', { name: /^Update center/ }));
    const updates = within(screen.getByRole('dialog', { name: 'Update Center' }));
    fireEvent.click(updates.getByRole('button', { name: /Zigbee2MQTT/ }));
    expect(updates.getByRole('button', { name: /^Skip$/ })).toBeTruthy();
    expect(updates.getByRole('button', { name: /^Update$/ })).toBeTruthy();
  });

  it('opens the Settings hub for an unknown settings address instead of the System page', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings/no-such-page" />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Home settings' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'System status' })).toBeNull();
  });

  it('confirms the diagnostics download in English too', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:diagnostics'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings/advanced" />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }));
    expect(screen.getByRole('status').textContent).toMatch(/Diagnostics downloaded/);
  });
});
