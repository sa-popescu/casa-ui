import { describe, expect, it } from 'vitest';
import { isPhoneAppSensor, pickOneEntityPerDevice, sortReachableFirst } from './roomEntityPolicy';

/** The bedroom camera and the baby camera of the real installation. */
const DEVICE_BY_ENTITY: Record<string, string> = {
  'camera.tapo_entrance_hd_stream': 'dev_dormitor_2',
  'camera.tapo_entrance_sd_stream': 'dev_dormitor_2',
  'camera.tapo_entrance_sd_stream_direct': 'dev_dormitor_2',
  'camera.monitorizare_bebe_sd_stream': 'dev_bebe',
  'camera.monitorizare_bebe_hd_stream_direct': 'dev_bebe',
};
const deviceIdOf = (entityId: string) => DEVICE_BY_ENTITY[entityId];

describe('isPhoneAppSensor', () => {
  it('takes the readings of the companion app out of the room', () => {
    expect(isPhoneAppSensor('sensor.iphone_andreea_battery_level', 'mobile_app')).toBe(true);
    expect(isPhoneAppSensor('binary_sensor.iphone_andreea_focus', 'mobile_app')).toBe(true);
  });

  it('leaves every other sensor, and the app entities that are not readings, alone', () => {
    expect(isPhoneAppSensor('sensor.tapobebe_temperature', 'tapo_control')).toBe(false);
    expect(isPhoneAppSensor('device_tracker.iphone_andreea', 'mobile_app')).toBe(false);
    expect(isPhoneAppSensor('sensor.anything', null)).toBe(false);
  });
});

describe('pickOneEntityPerDevice', () => {
  it('shows a camera once, on its base stream', () => {
    expect(
      pickOneEntityPerDevice(
        ['camera.tapo_entrance_sd_stream_direct', 'camera.tapo_entrance_sd_stream', 'camera.tapo_entrance_hd_stream'],
        deviceIdOf,
      ),
    ).toEqual(['camera.tapo_entrance_hd_stream']);
  });

  it('prefers a stream that answers over a shorter one that does not', () => {
    const offline = new Set(['camera.monitorizare_bebe_sd_stream']);
    expect(
      pickOneEntityPerDevice(
        ['camera.monitorizare_bebe_sd_stream', 'camera.monitorizare_bebe_hd_stream_direct'],
        deviceIdOf,
        (entityId) => !offline.has(entityId),
      ),
    ).toEqual(['camera.monitorizare_bebe_hd_stream_direct']);
  });

  it('keeps entities without a device, in the order devices first appear', () => {
    expect(
      pickOneEntityPerDevice(
        ['camera.monitorizare_bebe_sd_stream', 'camera.garden', 'camera.tapo_entrance_hd_stream'],
        deviceIdOf,
      ),
    ).toEqual(['camera.monitorizare_bebe_sd_stream', 'camera.garden', 'camera.tapo_entrance_hd_stream']);
  });
});

describe('sortReachableFirst', () => {
  it('moves what does not answer to the end without reordering either group', () => {
    const offline = new Set(['camera.a', 'camera.c']);
    expect(sortReachableFirst(['camera.a', 'camera.b', 'camera.c', 'camera.d'], (id) => !offline.has(id))).toEqual([
      'camera.b',
      'camera.d',
      'camera.a',
      'camera.c',
    ]);
  });
});
