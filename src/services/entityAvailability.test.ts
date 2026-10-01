import { describe, expect, it } from 'vitest';
import { isEntityUnavailable } from './entityAvailability';

describe('isEntityUnavailable', () => {
  it('treats unavailable as an outage in every domain', () => {
    expect(isEntityUnavailable('light.ceiling_fan', 'unavailable')).toBe(true);
    expect(isEntityUnavailable('button.restart', 'unavailable')).toBe(true);
    expect(isEntityUnavailable('camera.tapo_entrance', 'Unavailable ')).toBe(true);
  });

  it('treats unknown as an outage for entities that report a state', () => {
    expect(isEntityUnavailable('sensor.nurserycam_temperature', 'unknown')).toBe(true);
    expect(isEntityUnavailable('switch.cam2_privacy', 'unknown')).toBe(true);
    expect(isEntityUnavailable('media_player.living_room_tv', 'unknown')).toBe(true);
  });

  it('keeps entities whose resting state is unknown', () => {
    // A button that was never pressed, a scene never activated, an event that
    // has not fired: all perfectly healthy.
    expect(isEntityUnavailable('button.cam2_reboot', 'unknown')).toBe(false);
    expect(isEntityUnavailable('input_button.doorbell_test', 'unknown')).toBe(false);
    expect(isEntityUnavailable('scene.movie_night', 'unknown')).toBe(false);
    expect(isEntityUnavailable('event.styrbar_action', 'unknown')).toBe(false);
  });

  it('does not mistake a state that has not arrived for an outage', () => {
    expect(isEntityUnavailable('light.hol', undefined)).toBe(false);
    expect(isEntityUnavailable('light.hol', null)).toBe(false);
  });

  it('reads real states as available, an empty one included', () => {
    expect(isEntityUnavailable('fan.ceiling_fan', 'off')).toBe(false);
    expect(isEntityUnavailable('sensor.debara_blank', '')).toBe(false);
    expect(isEntityUnavailable('sensor.living_temperature', '21.5')).toBe(false);
  });
});
