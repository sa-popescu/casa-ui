import { describe, expect, it } from 'vitest';
import type { SharedHouseConfiguration } from '../../../services/dashboardConfigurationRepository';
import type { HaEntityState } from '../../../types/ha';
import {
  buildSetupScanSummary,
  countEntities,
  countRegistryEntries,
  hasScanConnectionFailed,
  scanRequiresNewAccess,
  sharedConfigurationErrorKey,
  summarizeExistingConfiguration,
} from './setupScanModel';

const entity = (state: string) => ({ state, rawAttributes: {} }) as unknown as HaEntityState;

describe('counting what Home Assistant has', () => {
  it('counts the entities the panel delivered', () => {
    expect(countEntities({ 'light.a': entity('on'), 'switch.b': entity('off') })).toBe(2);
  });

  it('counts a registry list, bare or wrapped, and nothing else', () => {
    expect(countRegistryEntries([{}, {}], 'entities')).toBe(2);
    expect(countRegistryEntries({ entities: [{}], devices: [{}, {}] }, 'devices')).toBe(2);
    expect(countRegistryEntries({ entities: 'many' }, 'entities')).toBe(0);
    expect(countRegistryEntries(null, 'entities')).toBe(0);
  });
});

describe('buildSetupScanSummary', () => {
  const entityEntries: Array<[string, HaEntityState]> = [
    ['light.kitchen', entity('on')],
    ['sensor.door_battery', entity('unavailable')],
    ['sensor.power', entity('12')],
  ];

  it('prefers the registries and names the user who may manage Home Assistant', () => {
    const summary = buildSetupScanSummary({
      currentUserPayload: { name: 'Ana', is_owner: true },
      entityRegistry: { entities: [{ ei: 'light.kitchen' }, { ei: 'sensor.door_battery' }, { ei: 'sensor.power' }, { ei: 'switch.x' }] },
      deviceRegistry: [{ id: 'd1' }, { id: 'd2' }],
      areaRegistry: [{ area_id: 'kitchen' }],
      entityEntries,
      knownAreaCount: 5,
    });
    expect(summary).toMatchObject({
      entities: 4,
      devices: 2,
      areas: 1,
      unavailable: 1,
      domains: { light: 1, sensor: 2 },
      userName: 'Ana',
      canManageHa: true,
    });
  });

  it('falls back on the states and the known areas when the registries did not answer', () => {
    const summary = buildSetupScanSummary({
      currentUserPayload: null,
      entityRegistry: null,
      deviceRegistry: null,
      areaRegistry: null,
      entityEntries,
      knownAreaCount: 5,
    });
    expect(summary).toMatchObject({ entities: 3, devices: 0, areas: 5, unavailable: 1, userName: undefined, canManageHa: false });
    expect(Object.values(summary.groups ?? {}).reduce((total, count) => total + count, 0)).toBe(3);
  });
});

describe('a scan that stops', () => {
  it('names the message for each probe that failed', () => {
    expect(sharedConfigurationErrorKey('invalid')).toBe('scan.error.invalidShared');
    expect(sharedConfigurationErrorKey('integration_missing')).toBe('scan.error.integrationMissing');
    expect(sharedConfigurationErrorKey('unavailable')).toBe('scan.error.sharedUnavailable');
  });

  it('fails on a lost connection, a refused session or a probe error', () => {
    expect(hasScanConnectionFailed('error', null)).toBe(true);
    expect(hasScanConnectionFailed('offline', null)).toBe(true);
    expect(hasScanConnectionFailed('reauth_required', null)).toBe(true);
    expect(hasScanConnectionFailed('connected', 'Not found')).toBe(true);
    expect(hasScanConnectionFailed('connecting', null)).toBe(false);
  });

  it('asks for a new sign-in only for a refused direct connection', () => {
    expect(scanRequiresNewAccess('reauth_required', false)).toBe(true);
    expect(scanRequiresNewAccess('reauth_required', true)).toBe(false);
    expect(scanRequiresNewAccess('error', false)).toBe(false);
  });

  it('reduces an existing configuration to what the step shows', () => {
    const document = {
      revision: 44,
      updatedAt: '2026-08-26T08:30:00.000Z',
      dashboard: { sections: [{}, {}], widgets: [{}] },
    } as unknown as SharedHouseConfiguration;
    expect(summarizeExistingConfiguration(document)).toEqual({
      revision: 44,
      updatedAt: '2026-08-26T08:30:00.000Z',
      sections: 2,
      widgets: 1,
    });
  });
});
