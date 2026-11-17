import { describe, expect, it } from 'vitest';
import { isEquipmentNavigationTarget as isShellEquipmentTarget, resolveDashboardRouteFlags, isNestedDashboardNavigationTarget } from '../../components/dashboard/mainboard/mainBoardNavigation';
import {
  APPLIANCES_ROUTE,
  EQUIPMENT_ROUTE,
  PROFILES_ROUTE,
  THIS_DEVICE_ROUTE,
  applianceRoute,
  newProfileRoute,
  parseEquipmentRoute,
  profileRoute,
  sceneTestRoute,
  screenRoute,
} from './equipmentRoute';

describe('the Dispozitive routes', () => {
  it('opens the screens, the appliances and one of each', () => {
    expect(parseEquipmentRoute(EQUIPMENT_ROUTE)).toEqual({ kind: 'screens' });
    expect(parseEquipmentRoute(APPLIANCES_ROUTE)).toEqual({ kind: 'appliances' });
    expect(parseEquipmentRoute(screenRoute('a1b2'))).toEqual({ kind: 'screen', deviceId: 'a1b2' });
    expect(parseEquipmentRoute(applianceRoute('dev 1'))).toEqual({ kind: 'appliance', applianceId: 'dev 1' });
    expect(parseEquipmentRoute(THIS_DEVICE_ROUTE)).toEqual({ kind: 'thisDevice' });
    expect(parseEquipmentRoute(sceneTestRoute('snow'))).toEqual({ kind: 'sceneTest', weather: 'snow' });
    expect(parseEquipmentRoute(`${THIS_DEVICE_ROUTE}/scene-test?weather=hail`)).toEqual({ kind: 'sceneTest', weather: 'storm' });
    expect(parseEquipmentRoute(PROFILES_ROUTE)).toEqual({ kind: 'profiles' });
    expect(parseEquipmentRoute(profileRoute('pool_pump'))).toEqual({ kind: 'profile', profileId: 'pool_pump' });
    expect(parseEquipmentRoute(newProfileRoute('plug'))).toEqual({ kind: 'profile', profileId: 'new', copyOf: 'plug' });
  });

  it('works for the hash routes of embedded installs and ignores other pages', () => {
    expect(parseEquipmentRoute('/casaui#/equipment?tab=appliances')).toEqual({ kind: 'appliances' });
    expect(parseEquipmentRoute('/rooms')).toBeNull();
    // The old /devices address is not this page's (it belonged to an app that is gone).
    expect(parseEquipmentRoute('/devices')).toBeNull();
  });

  it('is a page of its own for the shell, and its details hide the phone tab bar', () => {
    expect(isShellEquipmentTarget(EQUIPMENT_ROUTE)).toBe(true);
    expect(resolveDashboardRouteFlags(APPLIANCES_ROUTE, true)).toMatchObject({ isEquipment: true, isMedia: false, isEditAvailable: false });
    expect(isNestedDashboardNavigationTarget(EQUIPMENT_ROUTE)).toBe(false);
    expect(isNestedDashboardNavigationTarget(APPLIANCES_ROUTE)).toBe(false);
    expect(isNestedDashboardNavigationTarget(screenRoute('a1b2'))).toBe(true);
  });
});
