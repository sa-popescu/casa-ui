import { describe, expect, it } from 'vitest';
import {
  resolveCameraPtzButtonPressSequence,
  resolveCameraPtzServiceTarget,
} from './mainBoardCameraModel';

describe('mainBoardCameraModel', () => {
  it('resolves the first supported PTZ service and its fields', () => {
    const target = resolveCameraPtzServiceTarget({
      onvif: {
        ptz: {
          fields: {
            pan: {},
            tilt: {},
          },
        },
      },
    });

    expect(target?.domain).toBe('onvif');
    expect(target?.service).toBe('ptz');
    expect(target?.fields).toEqual(new Set(['pan', 'tilt']));
  });

  it('maps diagonal PTZ movement to two button presses', () => {
    expect(
      resolveCameraPtzButtonPressSequence('up_right', {
        up: 'button.camera_up',
        right: 'button.camera_right',
      }),
    ).toEqual(['button.camera_up', 'button.camera_right']);
  });
});
