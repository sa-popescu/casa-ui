import { describe, expect, it } from 'vitest';
import {
  buildRoomTileWidget,
  isRoomTileWide,
  resolveRoomTileKind,
  selectRoomOtherEntityIds,
  type RoomRegistryEntity,
} from './roomTileModel';

function registry(entries: Array<Partial<RoomRegistryEntity> & { entityId: string }>) {
  return new Map(
    entries.map((entry) => [
      entry.entityId,
      { deviceId: null, entityCategory: null, hiddenBy: null, ...entry } satisfies RoomRegistryEntity,
    ]),
  );
}

describe('resolveRoomTileKind', () => {
  it('uses the compact detail kinds and adds cameras and locks', () => {
    expect(resolveRoomTileKind('light.kitchen')).toBe('light');
    expect(resolveRoomTileKind('input_boolean.guest_mode')).toBe('switch');
    expect(resolveRoomTileKind('scene.movie')).toBe('action');
    expect(resolveRoomTileKind('humidifier.bedroom')).toBe('humidifier');
    expect(resolveRoomTileKind('camera.entrance')).toBe('camera');
    expect(resolveRoomTileKind('lock.front_door')).toBe('lock');
  });

  it('has no tile for what is not a device', () => {
    expect(resolveRoomTileKind('update.bulb_firmware')).toBeNull();
    expect(resolveRoomTileKind('automation.night')).toBeNull();
    expect(resolveRoomTileKind('weather.home')).toBeNull();
  });
});

describe('room tile widgets', () => {
  it('builds a card that never shares an id with a Home card', () => {
    const widget = buildRoomTileWidget('light.kitchen', 'light', 'Kitchen');
    expect(widget).toMatchObject({ id: 'rooms:light.kitchen', kind: 'light', entityId: 'light.kitchen', title: 'Kitchen' });
  });

  it('draws climate and players two columns wide, as Home does', () => {
    expect(isRoomTileWide('climate')).toBe(true);
    expect(isRoomTileWide('media')).toBe(true);
    expect(isRoomTileWide('light')).toBe(false);
  });
});

describe('selectRoomOtherEntityIds', () => {
  it('keeps devices of their own and drops configuration and hidden entities', () => {
    const ids = ['cover.blind', 'button.restart', 'script.goodnight', 'select.mode'];
    const selected = selectRoomOtherEntityIds(
      ids,
      ids,
      registry([
        { entityId: 'cover.blind' },
        { entityId: 'button.restart', entityCategory: 'config' },
        { entityId: 'script.goodnight' },
        { entityId: 'select.mode', hiddenBy: 'user' },
      ]),
    );
    expect(selected).toEqual(['cover.blind', 'script.goodnight']);
  });

  it('leaves an accessory to the detail of the device it belongs to', () => {
    const roomIds = ['camera.entrance', 'button.entrance_move_up', 'humidifier.lv600s', 'number.lv600s_mist', 'switch.lv600s_display'];
    const selected = selectRoomOtherEntityIds(
      ['button.entrance_move_up', 'humidifier.lv600s', 'number.lv600s_mist'],
      roomIds,
      registry([
        { entityId: 'camera.entrance', deviceId: 'cam' },
        { entityId: 'button.entrance_move_up', deviceId: 'cam' },
        { entityId: 'humidifier.lv600s', deviceId: 'lv600s' },
        { entityId: 'number.lv600s_mist', deviceId: 'lv600s' },
        { entityId: 'switch.lv600s_display', deviceId: 'lv600s' },
      ]),
    );
    // The camera's pan button and the humidifier's mist level stay in their
    // detail; the humidifier itself outranks its own display switch.
    expect(selected).toEqual(['humidifier.lv600s']);
  });

  it('never offers sensors, which have a strip of their own', () => {
    expect(selectRoomOtherEntityIds(['sensor.power'], ['sensor.power'], registry([{ entityId: 'sensor.power' }]))).toEqual([]);
  });
});
