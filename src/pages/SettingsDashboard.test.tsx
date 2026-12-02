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

const householdMember = createDashboardSecurityValue({
  haStatus: 'connected',
  user: { id: 'member-1' },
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
      id: 'person.elena',
      name: 'Elena',
      avatarUrl: '/avatars/elena.jpg',
      isCurrent: true,
    },
  ],
  onDeveloperModeChange: vi.fn(),
  onCallService: vi.fn(async () => true),
};

const profile = {
  name: 'Elena',
  detail: 'elena@example.com',
  avatarUrl: '/avatars/elena.jpg',
  onOpen: vi.fn(),
};

// The hub's groups by their headings, each with the titles of its rows.
function hubGroups() {
  return screen.getAllByRole('region').map((region) => ({
    title: within(region).getByRole('heading', { level: 2 }).textContent,
    rows: within(region)
      .getAllByRole('button')
      .map((button) => button.querySelector('span.min-w-0 > span')?.textContent ?? ''),
  }));
}

describe('SettingsDashboard hub', () => {
  it('renders the overview in English when selected on this device', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings" />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search settings' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Now' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'All settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^System and maintenance/ })).toBeTruthy();
  });

  it('finds any setting by a word, and opens it', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    const onNavigate = vi.fn();
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
          onNavigate={onNavigate}
          haDeviceRegistry={[{ id: 'plug-1', name: 'P110', nameByUser: 'Tapo office plug' }]}
        />
      </DashboardSecurityProvider>,
    );
    const field = screen.getByRole('searchbox', { name: 'Search settings' });

    // A Casa UI page, by its name: the categories give way to the results.
    fireEvent.change(field, { target: { value: 'conn' } });
    expect(screen.queryByRole('heading', { name: 'All settings' })).toBeNull();
    // The connection row carries its status in words.
    fireEvent.click(screen.getByRole('button', { name: /^Connection\s*System and maintenance\s*Online/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('/settings/connections');

    // A Home Assistant page, by what it is for.
    fireEvent.change(field, { target: { value: 'wifi' } });
    fireEvent.click(screen.getByRole('button', { name: /^Network/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('/settings/ha/network');

    // A device, by its name, comes before the page that only mentions the word; Enter opens it.
    fireEvent.change(field, { target: { value: 'tapo' } });
    expect(screen.getByRole('heading', { name: 'Devices' })).toBeTruthy();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onNavigate).toHaveBeenLastCalledWith('/settings/devices/plug-1');

    // Something not set up: the integrations that can be added, searched already.
    fireEvent.change(field, { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing found for “zzz”.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Add an integration/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('/settings/ha/add-integration?q=zzz');

    // Escape empties the field and brings the hub back.
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.getByRole('heading', { name: 'All settings' })).toBeTruthy();
  });

  it('lists an administrator’s settings as grouped rows, not bento cards', () => {
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
          profile={profile}
          appearanceMode="auto"
          onAppearanceModeChange={vi.fn()}
          haAreas={[
            { area_id: 'kitchen', name: 'Cucina' },
            { area_id: 'bedroom', name: 'Camera' },
          ]}
          haStates={{
            'update.core': {
              state: 'on',
              rawAttributes: { friendly_name: 'Core', installed_version: '1', latest_version: '2' },
            },
          }}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Impostazioni', level: 1 })).toBeTruthy();
    // What wants attention now, then a handful of categories, each naming what it holds.
    expect(hubGroups()).toEqual([
      { title: 'Adesso', rows: ['Salute della casa', 'Centro aggiornamenti'] },
      {
        title: 'Tutte le impostazioni',
        rows: [
          'Casa',
          'Integrazioni e dispositivi',
          'Automazioni e scene',
          'Avvisi e notifiche',
          'Persone e account',
          'Aspetto e questo dispositivo',
          'Sistema e manutenzione',
          'Avanzate',
        ],
      },
    ]);
    expect(screen.getByRole('button', { name: /^Integrazioni e dispositivi\s*Integrazioni, Dispositivi, Entità, Tipi di apparecchio/ })).toBeTruthy();
    // A one-line value on the right of each row.
    expect(screen.getByRole('button', { name: /^Centro aggiornamenti\s*1 aggiornamento/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Elena' })).toBeTruthy();
    // No card that lifts on hover, no glass.
    expect(document.querySelector('[class*="hover:-translate-y"]')).toBeNull();
    expect(document.querySelector('[class*="backdrop-blur"]')).toBeNull();
  });

  it('shows a household member only what they can use', () => {
    render(
      <DashboardSecurityProvider value={householdMember}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings" profile={profile} />
      </DashboardSecurityProvider>,
    );

    expect(hubGroups()).toEqual([
      { title: 'Adesso', rows: ['Salute della casa'] },
      {
        title: 'Tutte le impostazioni',
        rows: ['Avvisi e notifiche', 'Aspetto e questo dispositivo', 'Sistema e manutenzione'],
      },
    ]);
    // Nothing a member cannot open, not even in the search.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'integrazion' } });
    expect(screen.queryByRole('button', { name: /^Integrazioni/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aggiungi un’integrazione/ })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'lingua' } });
    expect(screen.getByRole('button', { name: /^Lingua/ })).toBeTruthy();
  });

  it('opens each category, and each row of it at a stable address', () => {
    const onNavigate = vi.fn();
    const { unmount } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings" onNavigate={onNavigate} profile={profile} />
      </DashboardSecurityProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Integrazioni e dispositivi/ }));
    expect(onNavigate).toHaveBeenLastCalledWith('/settings/section/devices');
    fireEvent.click(screen.getByRole('button', { name: /^Elena/ }));
    expect(profile.onOpen).toHaveBeenCalledTimes(1);
    unmount();

    const rows: Array<[string, RegExp, string]> = [
      ['home', /^Stanze e piani\s*2 stanze/, '/rooms'],
      // The Security page itself: the settings page in between was one button.
      ['home', /^Sicurezza/, '/security'],
      ['home', /^Zone/, '/settings/ha/zones'],
      ['devices', /^Integrazioni/, '/settings/ha/integrations'],
      ['devices', /^Dispositivi(?! Casa UI)/, '/settings/devices'],
      ['devices', /^Entità/, '/settings/entities'],
      ['automations', /^Scene/, '/settings/ha/scenes'],
      ['alerts', /^Avvisi e attenzione/, '/settings/attention'],
      ['people', /^Persone e accessi/, '/settings/access'],
      ['personal', /^Aspetto\s*Sistema/, '/settings/appearance'],
      ['personal', /^Lingua/, '/settings/language'],
      // This browser as a screen, and wall tablet mode: on the Dispozitive page.
      ['personal', /^Questo dispositivo/, '/equipment/this-device'],
      ['system', /^Connessione/, '/settings/connections'],
      ['system', /^Sistema/, '/settings/system'],
      ['system', /^Configurazione di Casa UI/, '/settings/data'],
      ['system', /^Errori e avvisi/, '/settings/ha/log'],
      ['advanced', /^Avanzate/, '/settings/advanced'],
    ];
    for (const [category, name, path] of rows) {
      const opened = vi.fn();
      const { unmount: close } = render(
        <DashboardSecurityProvider value={security}>
          <SettingsDashboard
            {...baseProps}
            developerMode
            appearanceMode="auto"
            onAppearanceModeChange={vi.fn()}
            haAreas={[
              { area_id: 'kitchen', name: 'Cucina' },
              { area_id: 'bedroom', name: 'Camera' },
            ]}
            navigationRoute={`/settings/section/${category}`}
            onNavigate={opened}
          />
        </DashboardSecurityProvider>,
      );
      fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name }));
      expect([category, opened.mock.calls.at(-1)?.[0]]).toEqual([category, path]);
      // Back from the category is the hub.
      fireEvent.click(screen.getByRole('button', { name: 'Impostazioni' }));
      expect(opened).toHaveBeenLastCalledWith('/settings');
      close();
    }
  });

  it('sends the old addresses of the screens and wall tablet pages to Dispozitive', () => {
    const cases: Array<[string, string]> = [
      ['/settings/tablet', '/equipment/this-device'],
      ['/settings/casa-devices', '/equipment'],
      ['/settings/casa-devices/0123456789abcdef0123456789abcdef', '/equipment/screen/0123456789abcdef0123456789abcdef'],
    ];
    cases.forEach(([from, to]) => {
      const onNavigate = vi.fn();
      const { unmount } = render(
        <DashboardSecurityProvider value={security}>
          <SettingsDashboard {...baseProps} navigationRoute={from} onNavigate={onNavigate} profile={profile} />
        </DashboardSecurityProvider>,
      );
      expect(onNavigate).toHaveBeenCalledWith(to);
      unmount();
    });
  });

  it('opens the device-area assistant from the hub while a device has no room', () => {
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings"
          haAreas={[{ area_id: 'kitchen', name: 'Cucina' }]}
          haDeviceRegistry={[{ id: 'kitchen-light', name: 'Luce cucina' }]}
          haEntityRegistry={[{ entityId: 'light.cucina', deviceId: 'kitchen-light' }]}
        />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Dispositivi senza stanza\s*1/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('opens the updates straight from their row', () => {
    const onNavigate = vi.fn();
    const updateStates = {
      'update.zigbee2mqtt_update': {
        state: 'on',
        rawAttributes: { friendly_name: 'Zigbee2MQTT', installed_version: '2.1.0', latest_version: '2.2.0' },
      },
    };
    const { rerender } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} haStates={updateStates} navigationRoute="/settings" onNavigate={onNavigate} />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Centro aggiornamenti/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/system');
    rerender(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} haStates={updateStates} navigationRoute="/settings/system" onNavigate={onNavigate} />
      </DashboardSecurityProvider>,
    );
    expect(within(screen.getByRole('dialog', { name: 'Centro aggiornamenti' })).getByText('Zigbee2MQTT')).toBeTruthy();
  });

  describe('Casa UI update', () => {
    const casaUi = (state: string, installed: string, latest: string) => ({
      'update.casa_ui_update': {
        state,
        rawAttributes: {
          title: 'Casa UI',
          installed_version: installed,
          latest_version: latest,
          release_url: 'https://github.com/sa-popescu/casa-ui/releases/v1.13.0',
        },
      },
    });
    const panels = (version: string) => vi.fn(async () => ({ casaui: { config: { version } } }));

    beforeEach(() => {
      vi.stubGlobal('__APP_VERSION__', '1.12.0');
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'ro');
    });

    it('installs the release HACS offers from the top of Settings', () => {
      const onCallService = vi.fn(async () => true);
      render(
        <DashboardSecurityProvider value={security}>
          <SettingsDashboard
            {...baseProps}
            haStates={casaUi('on', 'v1.12.0', 'v1.13.0')}
            onCallService={onCallService}
            onCallHaApi={panels('1.12.0')}
            navigationRoute="/settings"
          />
        </DashboardSecurityProvider>,
      );
      const card = screen.getByTestId('casaui-update-card');
      expect(within(card).getByText('Casa UI 1.13.0 este disponibil')).toBeTruthy();
      expect(within(card).getByRole('link', { name: /Ce e nou/ }).getAttribute('href')).toContain('/releases/v1.13.0');
      fireEvent.click(within(card).getByRole('button', { name: /Actualizează/ }));
      expect(onCallService).toHaveBeenCalledWith('update', 'install', { entity_id: 'update.casa_ui_update' });
    });

    it('asks to restart Home Assistant after the install', async () => {
      const onCallService = vi.fn(async () => true);
      render(
        <DashboardSecurityProvider value={security}>
          <SettingsDashboard
            {...baseProps}
            haStates={casaUi('off', 'v1.13.0', 'v1.13.0')}
            onCallService={onCallService}
            onCallHaApi={panels('1.12.0')}
            navigationRoute="/settings"
          />
        </DashboardSecurityProvider>,
      );
      const card = await screen.findByTestId('casaui-update-card');
      expect(within(card).getByText('Casa UI 1.13.0 este instalat')).toBeTruthy();
      fireEvent.click(within(card).getByRole('button', { name: /Repornește Home Assistant/ }));
      expect(onCallService).toHaveBeenCalledWith('homeassistant', 'restart', {});
    });

    it('asks to reload once Home Assistant runs the new release', async () => {
      render(
        <DashboardSecurityProvider value={householdMember}>
          <SettingsDashboard
            {...baseProps}
            haStates={casaUi('off', 'v1.13.0', 'v1.13.0')}
            onCallHaApi={panels('1.13.0')}
            navigationRoute="/settings"
          />
        </DashboardSecurityProvider>,
      );
      expect(await screen.findByText('Rulează Casa UI 1.13.0')).toBeTruthy();
      expect(screen.getByRole('button', { name: /Reîncarcă/ })).toBeTruthy();
    });

    it('offers a household member no install', () => {
      render(
        <DashboardSecurityProvider value={householdMember}>
          <SettingsDashboard {...baseProps} haStates={casaUi('on', 'v1.12.0', 'v1.13.0')} navigationRoute="/settings" />
        </DashboardSecurityProvider>,
      );
      expect(screen.queryByTestId('casaui-update-card')).toBeNull();
    });
  });

  it('opens House health from its row, with the count on it', () => {
    const onNavigate = vi.fn();
    const lowBattery = {
      'sensor.remote_battery': { state: '4', rawAttributes: { device_class: 'battery', friendly_name: 'Telecomando' } },
    };
    const { rerender } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} haStates={lowBattery} navigationRoute="/settings" onNavigate={onNavigate} />
      </DashboardSecurityProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Salute della casa\s*1 problema/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/health');
    rerender(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} haStates={lowBattery} navigationRoute="/settings/health" onNavigate={onNavigate} />
      </DashboardSecurityProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Salute della casa', level: 1 })).toBeTruthy();
    expect(screen.getByText('1 cosa richiede attenzione')).toBeTruthy();
  });

  it('sends the retired pages and unknown addresses to the hub', () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    for (const route of ['/settings/home', '/settings/dashboard', '/settings/security', '/settings/no-such-page']) {
      const { unmount } = render(
        <DashboardSecurityProvider value={security}>
          <SettingsDashboard {...baseProps} navigationRoute={route} />
        </DashboardSecurityProvider>,
      );
      expect(screen.getByRole('heading', { name: 'Settings', level: 1 })).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'System status' })).toBeNull();
      unmount();
    }
  });
});

describe('SettingsDashboard pages', () => {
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

  it('lets an administrator edit the shared alert preferences', () => {
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings/attention" />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Avvisi e attenzione' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Mostra il Centro Attenzione' })).toHaveProperty('disabled', false);
  });

  it('shows a member the alert preferences read-only, with who changes them', () => {
    render(
      <DashboardSecurityProvider value={householdMember}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings/attention" />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('switch', { name: 'Mostra il Centro Attenzione' })).toHaveProperty('disabled', true);
    expect(screen.getByText(/sola lettura/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ripristina consigliate' })).toBeNull();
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

  it('names the configuration page after Casa UI, apart from Home Assistant backups', () => {
    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/data"
          managedSectionContent={<div>Esporta e ripristina</div>}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Configurazione di Casa UI' })).toBeTruthy();
  });

  it('switches the theme and the language of this device from their pages', () => {
    const onAppearanceModeChange = vi.fn();
    const onNavigate = vi.fn();
    const { unmount } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/appearance"
          appearanceMode="auto"
          onAppearanceModeChange={onAppearanceModeChange}
          onNavigate={onNavigate}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByRole('button', { name: 'Sistema' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Scuro' }));
    expect(onAppearanceModeChange).toHaveBeenCalledWith('dark');
    // Back to the category the page is in.
    fireEvent.click(screen.getByRole('button', { name: 'Impostazioni' }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/section/personal');
    unmount();

    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings/language" />
      </DashboardSecurityProvider>,
    );
    // The four languages Casa UI speaks, the current one marked.
    expect(document.querySelectorAll('button[aria-pressed]')).toHaveLength(4);
    expect(document.querySelector('button[aria-pressed="true"]')?.textContent).toMatch(/Italiano/);
    fireEvent.click(screen.getByRole('button', { name: /English/ }));
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
    expect(screen.getByRole('heading', { name: 'Language', level: 1 })).toBeTruthy();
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

  it('returns from the device and entity lists to their category', () => {
    const onNavigate = vi.fn();
    for (const route of ['/settings/devices', '/settings/entities']) {
      const { unmount } = render(
        <DashboardSecurityProvider value={security}>
          <SettingsDashboard {...baseProps} navigationRoute={route} onNavigate={onNavigate} />
        </DashboardSecurityProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Impostazioni' }));
      unmount();
    }
    expect(onNavigate.mock.calls.map(([path]) => path)).toEqual(['/settings/section/devices', '/settings/section/devices']);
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

  it('keeps one developer switch, on Advanced, and none on the System page', () => {
    const onDeveloperModeChange = vi.fn();
    const { unmount } = render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/system"
          onDeveloperModeChange={onDeveloperModeChange}
        />
      </DashboardSecurityProvider>,
    );
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByText('Developer')).toBeNull();
    // The connection status lives on the hub and the Connection page.
    expect(screen.queryByText(/Home Assistant · /)).toBeNull();
    // Casa UI's own export and restore live on the Configuration page.
    expect(screen.queryByRole('button', { name: /Esporta configurazione/ })).toBeNull();
    unmount();

    render(
      <DashboardSecurityProvider value={security}>
        <SettingsDashboard
          {...baseProps}
          navigationRoute="/settings/advanced"
          onDeveloperModeChange={onDeveloperModeChange}
        />
      </DashboardSecurityProvider>,
    );
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    fireEvent.click(screen.getByRole('switch', { name: 'Modalità sviluppatore' }));
    expect(onDeveloperModeChange).toHaveBeenCalledWith(true);
  });

  it('keeps Advanced for those who may switch developer mode', () => {
    render(
      <DashboardSecurityProvider value={householdMember}>
        <SettingsDashboard {...baseProps} navigationRoute="/settings/advanced" />
      </DashboardSecurityProvider>,
    );

    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Scarica diagnostica' })).toBeNull();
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
            'sensor.local_ip': sensor('192.168.1.50', undefined, { friendly_name: 'Local IP' }),
            'binary_sensor.rpi_power_status': sensor('off', undefined, { device_class: 'problem' }),
            'binary_sensor.zigbee_coordinator_down': sensor('off', undefined, { device_class: 'problem' }),
            'sensor.backup_backup_manager_state': sensor('idle', undefined, { device_class: 'enum' }),
          }}
        />
      </DashboardSecurityProvider>,
    );

    expect(screen.getByText('33%')).toBeTruthy();
    expect(screen.queryByText('6%')).toBeNull();
    expect(screen.getByText('43°')).toBeTruthy();
    // Italian writes a decimal comma, as Romanian does.
    expect(screen.getByText('2,5 GiB / 7,8 GiB')).toBeTruthy();
    expect(screen.getByText('0,34')).toBeTruthy();
    expect(screen.getByText('192.168.1.50')).toBeTruthy();
    expect(screen.getByText('IP pubblico')).toBeTruthy();
    expect(screen.getByText('188.26.38.33')).toBeTruthy();
    expect(screen.getByText('6,2 ms')).toBeTruthy();
    expect(screen.getByText('47,7 Mbit/s')).toBeTruthy();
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

    // The diagnostics download itself is on Advanced, once.
    expect(screen.queryByRole('button', { name: 'Scarica diagnostica' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Apri la diagnostica in Avanzate/ }));
    expect(onNavigate).toHaveBeenCalledWith('/settings/advanced');

    fireEvent.click(screen.getByRole('button', { name: 'Profilo' }));
    expect(onNavigate).toHaveBeenCalledWith('/profile');
  });

  it('tells a member on the support center who can download diagnostics', () => {
    render(
      <DashboardSecurityProvider value={householdMember}>
        <SettingsDashboard {...baseProps} navigationRoute="/support" />
      </DashboardSecurityProvider>,
    );

    expect(screen.queryByRole('button', { name: /diagnostica/ })).toBeNull();
    expect(screen.getByText(/Un amministratore può scaricare la diagnostica/)).toBeTruthy();
  });
});

describe('SettingsDashboard system maintenance access', () => {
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
    expect(screen.queryByRole('button', { name: /Back up Home Assistant now/ })).toBeNull();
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

  it('offers an administrator the update, Home Assistant backup and power actions', async () => {
    const onCallService = renderSystemPage(security);

    expect(screen.queryByText('Only an administrator can install updates.')).toBeNull();
    // "Backup" says whose: this one is Home Assistant's.
    expect(screen.getByText('Home Assistant backups')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back up Home Assistant now/ }));
    expect(onCallService).toHaveBeenCalledWith('backup', 'create', {});
    await screen.findByText('Backup started on Home Assistant.');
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
