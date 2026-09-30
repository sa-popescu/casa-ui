import { describe, expect, it } from 'vitest';
import {
  buildConfigEntriesRequest,
  buildZhaDevicesRequest,
  parseConfigEntries,
  parseZhaDevices,
  parseZhaLastSeen,
} from './houseHealthPayloads';

// Shapes as Home Assistant 2026.9.4 answered them on the owner's install,
// with invented names and ids.
const CONFIG_ENTRY = {
  created_at: 1734113571.569521,
  entry_id: '01JF0KJCQH9AZ2HRQD5Y0592FB',
  domain: 'tapo_control',
  title: '192.168.0.10',
  modified_at: 1734113571.569543,
  source: 'user',
  state: 'setup_retry',
  supports_options: true,
  supports_remove_device: false,
  supports_unload: true,
  supports_reconfigure: false,
  supported_subentry_types: {},
  pref_disable_new_entities: false,
  pref_disable_polling: false,
  disabled_by: null,
  reason: "HTTPSConnectionPool(host='192.168.0.10', port=443): Max retries exceeded",
  error_reason_translation_domain: null,
  error_reason_translation_key: null,
  error_reason_translation_placeholders: null,
  num_subentries: 0,
};

const ZHA_DEVICE = {
  ieee: 'd4:fe:28:ff:fe:00:00:01',
  nwk: 0,
  manufacturer: 'SONOFF',
  model: 'Dongle Plus MG24',
  name: 'SONOFF Dongle Plus MG24',
  quirk_applied: false,
  quirk_class: 'zigpy.device.Device',
  exposes_features: [],
  manufacturer_code: 43981,
  power_source: 'Mains',
  lqi: 255,
  rssi: 0,
  last_seen: '2026-09-30T11:54:28',
  available: true,
  device_type: 'Coordinator',
  signature: { node_descriptor: {}, endpoints: {}, manufacturer: 'SONOFF', model: 'Dongle Plus MG24' },
  active_coordinator: true,
  entities: [],
  neighbors: [],
  routes: [],
  endpoint_names: [],
  user_given_name: null,
  device_reg_id: 'cddaf6ec0ac7267796b95267e7517417',
  area_id: 'living_room',
};

describe('House health payloads', () => {
  it('asks with exactly { type }', () => {
    expect(buildConfigEntriesRequest()).toEqual({ type: 'config_entries/get' });
    expect(buildZhaDevicesRequest()).toEqual({ type: 'zha/devices' });
  });

  it('reads config entries, keeping what the page shows', () => {
    expect(parseConfigEntries([CONFIG_ENTRY, { domain: 'no_id' }, null])).toEqual([
      {
        entryId: '01JF0KJCQH9AZ2HRQD5Y0592FB',
        domain: 'tapo_control',
        title: '192.168.0.10',
        state: 'setup_retry',
        reason: "HTTPSConnectionPool(host='192.168.0.10', port=443): Max retries exceeded",
        reasonKey: undefined,
        disabledBy: undefined,
        source: 'user',
      },
    ]);
    expect(parseConfigEntries({ entries: [] })).toBeNull();
  });

  it('reads ZHA devices, their role, power and signal', () => {
    const sleepy = {
      ...ZHA_DEVICE,
      ieee: 'aa:bb',
      device_type: 'EndDevice',
      power_source: 'Battery or Unknown',
      lqi: null,
      rssi: null,
      user_given_name: 'Bedroom remote',
      available: false,
    };
    const [coordinator, remote] = parseZhaDevices([ZHA_DEVICE, sleepy, { name: 'no ieee' }]) ?? [];
    expect(coordinator).toMatchObject({
      ieee: 'd4:fe:28:ff:fe:00:00:01',
      name: 'SONOFF Dongle Plus MG24',
      role: 'coordinator',
      power: 'mains',
      lqi: 255,
      rssi: 0,
      available: true,
      deviceId: 'cddaf6ec0ac7267796b95267e7517417',
      areaId: 'living_room',
    });
    expect(remote).toMatchObject({ name: 'Bedroom remote', role: 'end_device', power: 'battery', lqi: null, rssi: null, available: false });
    expect(parseZhaDevices('nope')).toBeNull();
  });

  it('reads ZHA’s zone-less last_seen as the viewer’s local time', () => {
    expect(parseZhaLastSeen('2026-09-30T11:54:28')).toBe(new Date(2026, 8, 30, 11, 54, 28).getTime());
    expect(parseZhaLastSeen('never')).toBeUndefined();
    expect(parseZhaLastSeen(null)).toBeUndefined();
  });
});
