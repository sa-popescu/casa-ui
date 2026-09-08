import { describe, expect, it } from 'vitest';
import type { Widget } from '../../types/dashboardModels';
import {
  buildCoverCardModel,
  normalizeCoverDeviceClass,
  translateCoverDeviceClass,
} from './coverCardModel';
import {
  COVER_FEATURE_CLOSE,
  COVER_FEATURE_CLOSE_TILT,
  COVER_FEATURE_OPEN,
  COVER_FEATURE_OPEN_TILT,
  COVER_FEATURE_SET_POSITION,
  COVER_FEATURE_SET_TILT_POSITION,
  COVER_FEATURE_STOP,
  COVER_FEATURE_STOP_TILT,
} from '../../utils/coverUtils';

// Fixture owned by this test: a cover entity that exposes every cover feature.
const ALL_COVER_FEATURES =
  COVER_FEATURE_OPEN |
  COVER_FEATURE_CLOSE |
  COVER_FEATURE_SET_POSITION |
  COVER_FEATURE_STOP |
  COVER_FEATURE_OPEN_TILT |
  COVER_FEATURE_CLOSE_TILT |
  COVER_FEATURE_STOP_TILT |
  COVER_FEATURE_SET_TILT_POSITION;

const COVER_ENTITY_ID = 'cover.test_cover';

const widget: Widget = {
  id: COVER_ENTITY_ID,
  kind: 'cover',
  title: 'Cover di prova',
  entityId: COVER_ENTITY_ID,
  status: 'open',
  isOn: true,
  value: 70,
  unit: '%',
  coverTiltPosition: 45,
  layout: { i: COVER_ENTITY_ID, x: 0, y: 0, w: 2, h: 3 },
};

describe('buildCoverCardModel', () => {
  it('reads official cover position, tilt, device class and capabilities', () => {
    const model = buildCoverCardModel({
      widget,
      liveEntity: {
        state: 'opening',
        supportedFeatures: ALL_COVER_FEATURES,
        rawAttributes: {
          friendly_name: 'Garage',
          device_class: 'garage',
          current_cover_position: 42,
          current_cover_tilt_position: 25,
          supported_features: ALL_COVER_FEATURES,
        },
      },
    });

    expect(model.state).toBe('opening');
    expect(model.stateLabel).toBe('Apertura…');
    expect(model.position).toBe(42);
    expect(model.coverage).toBe(58);
    expect(model.tiltDegrees).toBe(23);
    expect(model.deviceClass).toBe('garage');
    expect(model.deviceClassLabel).toBe('Garage');
    expect(model.supportsOpen).toBe(true);
    expect(model.supportsClose).toBe(true);
    expect(model.supportsSetPosition).toBe(true);
    expect(model.supportsStop).toBe(true);
    expect(model.supportsOpenTilt).toBe(true);
    expect(model.supportsCloseTilt).toBe(true);
    expect(model.supportsSetTiltPosition).toBe(true);
    expect(model.supportsStopTilt).toBe(true);
  });

  it('keeps unavailable covers offline and hides tilt when it is not exposed', () => {
    const model = buildCoverCardModel({
      widget,
      liveEntity: {
        state: 'unavailable',
        rawAttributes: {
          friendly_name: 'Tapparella offline',
          device_class: 'shutter',
          supported_features: 0,
        },
      },
    });

    expect(model.state).toBe('unavailable');
    expect(model.tone).toBe('offline');
    expect(model.isAvailable).toBe(false);
    expect(model.hasTilt).toBe(false);
    expect(model.compactStateLabel).toBe('Non disponibile');
  });
});

describe('cover device class helpers', () => {
  it('normalizes official and inferred device classes', () => {
    expect(normalizeCoverDeviceClass('blind')).toBe('blind');
    expect(normalizeCoverDeviceClass(undefined, 'Tenda da sole patio')).toBe('awning');
    expect(normalizeCoverDeviceClass(undefined, 'Tenda oscurante camera')).toBe('shade');
    expect(normalizeCoverDeviceClass(undefined, 'Cancello ingresso')).toBe('gate');
    expect(translateCoverDeviceClass('window')).toBe('Finestra');
  });
});

describe('cover states', () => {
  it('reads a stopped cover with tilt through the card model', () => {
    const model = buildCoverCardModel({
      widget,
      liveEntity: {
        state: 'stopped',
        supportedFeatures: ALL_COVER_FEATURES,
        rawAttributes: {
          friendly_name: 'Tapparella',
          device_class: 'shutter',
          current_cover_position: 52,
          current_cover_tilt_position: 45,
          supported_features: ALL_COVER_FEATURES,
        },
      },
    });

    expect(model.state).toBe('stopped');
    expect(model.position).toBe(52);
    expect(model.hasTilt).toBe(true);
  });
});
