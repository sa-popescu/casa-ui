import { describe, expect, it } from 'vitest';
import type { SidebarQuickPath } from '../../navigation/applicationRoutes';
import {
  ALL_NAVIGATION_CAPABILITIES,
  isDashboardNavigationEntryActive,
  isPrimaryDashboardNavigationEntry,
  PRIMARY_DASHBOARD_ROUTE_IDS,
  resolveAvailableNavigationRouteIds,
  resolveBottomBarNavigationRouteIds,
  resolveDashboardNavigationEntries,
  resolveHomeNavigationCapabilities,
} from './dashboardNavigation';
import { at } from '../../test/must';

const NOTHING_AVAILABLE = {
  hasMediaPlayer: false,
  hasSecuritySurface: false,
  hasConsumptionSource: false,
};

describe('dashboardNavigation', () => {
  it('uses one canonical primary route set on every navigation surface', () => {
    const entries = resolveDashboardNavigationEntries([], PRIMARY_DASHBOARD_ROUTE_IDS);

    expect(entries.map(({ id, path, label }) => ({ id, path, label }))).toEqual([
      { id: 'home', path: '/home', label: 'Dashboard' },
      { id: 'rooms', path: '/rooms', label: 'Rooms' },
      { id: 'media', path: '/media', label: 'Media' },
      { id: 'security', path: '/security', label: 'Security' },
      { id: 'consumi', path: '/consumi', label: 'Consumption' },
    ]);
  });

  it('preserves user labels and icons while keeping the canonical route', () => {
    const configured: SidebarQuickPath[] = [
      { id: 'home', path: '/home', label: 'La mia casa', icon: 'light' },
    ];

    const [home] = resolveDashboardNavigationEntries(configured, ['home']);
    expect(home).toMatchObject({ id: 'home', path: '/home', label: 'La mia casa', icon: 'light' });
  });

  it('resolves active routes from the embedded location and editor selection', () => {
    const rooms = at(resolveDashboardNavigationEntries([], ['rooms']), 0);
    expect(isDashboardNavigationEntryActive({
      entry: rooms,
      isEditMode: false,
      activeRoute: '/rooms',
    })).toBe(true);
    expect(isDashboardNavigationEntryActive({
      entry: rooms,
      isEditMode: true,
      selectedPathId: rooms.id,
      activeRoute: '/home',
    })).toBe(true);
  });

  it('separates primary routes from drawer-only tools', () => {
    const home = at(resolveDashboardNavigationEntries([], ['home']), 0);
    const automation = at(resolveDashboardNavigationEntries([], ['automation']), 0);
    const access = at(resolveDashboardNavigationEntries([], ['access']), 0);
    expect(isPrimaryDashboardNavigationEntry(home)).toBe(true);
    expect(isPrimaryDashboardNavigationEntry(automation)).toBe(false);
    expect(isPrimaryDashboardNavigationEntry(access)).toBe(false);
    expect(access).toMatchObject({ id: 'access', path: '/access', label: 'Monimoto' });
  });
});

/**
 * The predicate that decides which tabs a home gets. It is wrong in ways that
 * are invisible by eye: a missing tab looks like a design decision, and a tab
 * that is present but empty looks like a bug in the page behind it.
 */
describe('home navigation capabilities', () => {
  it('reads a typical mix of integrations', () => {
    const capabilities = resolveHomeNavigationCapabilities([
      { entityId: 'media_player.bravia', platform: 'braviatv' },
      { entityId: 'camera.hol', platform: 'tapo_control' },
      { entityId: 'sensor.index_contor', platform: 'ebloc' },
      { entityId: 'light.dormitor', platform: 'zha' },
    ]);

    expect(capabilities).toEqual({
      hasMediaPlayer: true,
      hasSecuritySurface: true,
      hasConsumptionSource: true,
    });
  });

  it('offers nothing optional to a home that only has lights', () => {
    expect(
      resolveHomeNavigationCapabilities([
        { entityId: 'light.hall', platform: 'zha' },
        { entityId: 'switch.kettle', platform: 'tplink' },
      ]),
    ).toEqual(NOTHING_AVAILABLE);
  });

  it('accepts an alarm panel on its own as a security surface', () => {
    expect(
      resolveHomeNavigationCapabilities([{ entityId: 'alarm_control_panel.house' }]).hasSecuritySurface,
    ).toBe(true);
  });

  it('recognises consumption from a measuring sensor device class', () => {
    for (const deviceClass of ['energy', 'power', 'gas', 'water']) {
      expect(
        resolveHomeNavigationCapabilities([{ entityId: 'sensor.plug', deviceClass }])
          .hasConsumptionSource,
        deviceClass,
      ).toBe(true);
    }
  });

  it('does not read a setpoint or a humidity sensor as consumption', () => {
    expect(
      resolveHomeNavigationCapabilities([
        { entityId: 'number.charger_limit', deviceClass: 'power' },
        { entityId: 'sensor.bedroom_humidity', deviceClass: 'humidity' },
      ]).hasConsumptionSource,
    ).toBe(false);
  });

  it('recognises the e-bloc entities that carry no device class', () => {
    expect(
      resolveHomeNavigationCapabilities([
        { entityId: 'sensor.plati_si_chitante', platform: 'e_bloc' },
      ]).hasConsumptionSource,
    ).toBe(true);
  });

  it('keeps the order stable and drops only what is missing', () => {
    expect(resolveAvailableNavigationRouteIds(ALL_NAVIGATION_CAPABILITIES)).toEqual([
      'home',
      'rooms',
      'media',
      'security',
      'consumi',
    ]);

    expect(
      resolveAvailableNavigationRouteIds({
        hasMediaPlayer: false,
        hasSecuritySurface: true,
        hasConsumptionSource: false,
      }),
    ).toEqual(['home', 'rooms', 'security']);

    expect(resolveAvailableNavigationRouteIds(NOTHING_AVAILABLE)).toEqual(['home', 'rooms']);
  });

  it('caps the bottom bar at four entries so Settings still fits', () => {
    // This home has all three optional surfaces, so Consumption is the one
    // that moves to the sidebar rather than becoming a sixth tab.
    expect(resolveBottomBarNavigationRouteIds(ALL_NAVIGATION_CAPABILITIES)).toEqual([
      'home',
      'rooms',
      'media',
      'security',
    ]);

    expect(
      resolveBottomBarNavigationRouteIds({
        hasMediaPlayer: false,
        hasSecuritySurface: true,
        hasConsumptionSource: true,
      }),
    ).toEqual(['home', 'rooms', 'security', 'consumi']);
  });

  it('assumes everything is present when the home has not been measured', () => {
    expect(resolveAvailableNavigationRouteIds()).toEqual([...PRIMARY_DASHBOARD_ROUTE_IDS]);
  });
});
