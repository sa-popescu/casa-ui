import { describe, expect, it } from 'vitest';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import { buildFanCardModel } from './fanCardModel';
import {
  FAN_FEATURE_DIRECTION,
  FAN_FEATURE_OSCILLATE,
  FAN_FEATURE_PRESET_MODE,
  FAN_FEATURE_SET_SPEED,
  FAN_FEATURE_TURN_OFF,
  FAN_FEATURE_TURN_ON,
  fanPercentageToSpeed,
  fanSpeedToPercentage,
  resolveFanSpeedCount,
} from '../../utils/fanUtils';

const FAN_ENTITY_ID = 'fan.ceiling_fan';

const widget: Widget = {
  id: FAN_ENTITY_ID,
  kind: 'fan',
  title: 'Ceiling fan',
  entityId: FAN_ENTITY_ID,
  status: 'on',
  isOn: true,
  layout: { i: FAN_ENTITY_ID, x: 0, y: 0, w: 2, h: 3 },
};

/**
 * The bedroom ceiling fan, read from the live installation.
 *
 * 61 is TURN_ON(32) + TURN_OFF(16) + PRESET_MODE(8) + DIRECTION(4) +
 * SET_SPEED(1). OSCILLATE(2) is absent, and that absence is what the third
 * assertion in the first test is about.
 */
const CEILING_FAN_FEATURES = 61;

const ceilingFan: MockEntityState = {
  state: 'on',
  toggleOn: true,
  supportedFeatures: CEILING_FAN_FEATURES,
  presetMode: 'normal',
  rawAttributes: {
    friendly_name: 'Ventilator dormitor',
    supported_features: CEILING_FAN_FEATURES,
    percentage: 16,
    percentage_step: 16.666666666666668,
    preset_modes: ['normal', 'sleep', 'nature'],
    preset_mode: 'normal',
    direction: 'forward',
  },
};

/** A bare on/off fan: TURN_OFF(16) + TURN_ON(32), nothing else. */
const PLAIN_FAN_FEATURES = FAN_FEATURE_TURN_ON | FAN_FEATURE_TURN_OFF;

const plainFan: MockEntityState = {
  state: 'on',
  toggleOn: true,
  supportedFeatures: PLAIN_FAN_FEATURES,
  rawAttributes: {
    friendly_name: 'Extractor',
    supported_features: PLAIN_FAN_FEATURES,
  },
};

/** The same ceiling fan plus OSCILLATE, which makes 63. */
const OSCILLATING_FAN_FEATURES = CEILING_FAN_FEATURES | FAN_FEATURE_OSCILLATE;

const oscillatingFan: MockEntityState = {
  state: 'on',
  toggleOn: true,
  supportedFeatures: OSCILLATING_FAN_FEATURES,
  rawAttributes: {
    friendly_name: 'Pedestal fan',
    supported_features: OSCILLATING_FAN_FEATURES,
    percentage: 66,
    percentage_step: 16.666666666666668,
    preset_modes: ['normal', 'sleep', 'nature'],
    preset_mode: 'sleep',
    direction: 'reverse',
    oscillating: true,
  },
};

/** Running, but reporting no percentage at all. */
const nullPercentageFan: MockEntityState = {
  state: 'on',
  toggleOn: true,
  supportedFeatures: CEILING_FAN_FEATURES,
  rawAttributes: {
    friendly_name: 'Ventilator dormitor',
    supported_features: CEILING_FAN_FEATURES,
    percentage: null,
    percentage_step: 16.666666666666668,
    preset_modes: ['normal', 'sleep', 'nature'],
    preset_mode: 'normal',
    direction: 'forward',
  },
};

describe('buildFanCardModel: the bedroom ceiling fan (features 61)', () => {
  const model = buildFanCardModel({ widget, liveEntity: ceilingFan, locale: 'en' });

  it('reads six speeds from percentage_step and places 16% on the first one', () => {
    expect(model.speedCount).toBe(6);
    expect(model.percentage).toBe(16);
    expect(model.speed).toBe(1);
    expect(model.hasMeasuredSpeed).toBe(true);
    expect(model.speedLabel).toBe('Speed 1 of 6');
  });

  it('exposes exactly the features the entity declared', () => {
    expect(model.supportsToggle).toBe(true);
    expect(model.supportsSetSpeed).toBe(true);
    expect(model.supportsPresetMode).toBe(true);
    expect(model.supportsDirection).toBe(true);
  });

  it('offers no oscillation control, because OSCILLATE is not in 61', () => {
    expect(model.supportsOscillate).toBe(false);
    expect(model.oscillating).toBeUndefined();
    expect(model.detailItems.some((item) => item.label === 'Oscillation')).toBe(false);
  });

  it('offers the six speeds as detents rather than a continuous range', () => {
    expect(model.usesSpeedDetents).toBe(true);
    expect(model.percentageStep).toBeCloseTo(16.666666666666668, 10);
  });

  it('carries the preset names through untranslated', () => {
    expect(model.presetModes).toEqual(['normal', 'sleep', 'nature']);
    expect(model.presetMode).toBe('normal');
  });

  it('reports the direction the entity gave', () => {
    expect(model.direction).toBe('forward');
  });
});

describe('buildFanCardModel: the ceiling fan switched off', () => {
  const model = buildFanCardModel({
    widget,
    liveEntity: { ...ceilingFan, state: 'off', toggleOn: false },
    locale: 'en',
  });

  it('sits on the off detent while still reporting the percentage it will resume at', () => {
    expect(model.speed).toBe(0);
    expect(model.percentage).toBe(16);
    expect(model.hasMeasuredSpeed).toBe(true);
  });
});

describe('buildFanCardModel: a plain on/off fan (features 48)', () => {
  const model = buildFanCardModel({ widget, liveEntity: plainFan, locale: 'en' });

  it('offers a toggle and nothing else', () => {
    expect(model.supportsToggle).toBe(true);
    expect(model.supportsSetSpeed).toBe(false);
    expect(model.supportsPresetMode).toBe(false);
    expect(model.supportsDirection).toBe(false);
    expect(model.supportsOscillate).toBe(false);
  });

  it('renders no speed, preset, direction or oscillation data', () => {
    expect(model.percentage).toBeUndefined();
    expect(model.percentageStep).toBeUndefined();
    expect(model.speedCount).toBeUndefined();
    expect(model.speed).toBeUndefined();
    expect(model.presetModes).toEqual([]);
    expect(model.presetMode).toBeUndefined();
    expect(model.direction).toBeUndefined();
    expect(model.oscillating).toBeUndefined();
  });

  it('reduces the detail list to the state alone', () => {
    expect(model.detailItems).toEqual([{ label: 'Status', value: 'On' }]);
  });
});

describe('buildFanCardModel: a fan with oscillation (features 63)', () => {
  const model = buildFanCardModel({ widget, liveEntity: oscillatingFan, locale: 'en' });

  it('adds oscillation and nothing that was not declared', () => {
    expect(model.supportsOscillate).toBe(true);
    expect(model.oscillating).toBe(true);
    expect(model.detailItems.some((item) => item.label === 'Oscillation')).toBe(true);
  });

  it('still reads speed and direction from the measured attributes', () => {
    expect(model.speedCount).toBe(6);
    expect(model.speed).toBe(4);
    expect(model.direction).toBe('reverse');
    expect(model.presetMode).toBe('sleep');
  });
});

describe('buildFanCardModel: a fan running with percentage null', () => {
  const model = buildFanCardModel({ widget, liveEntity: nullPercentageFan, locale: 'en' });

  it('keeps the speed control available but reports no speed', () => {
    expect(model.supportsSetSpeed).toBe(true);
    expect(model.speedCount).toBe(6);
    expect(model.percentage).toBeUndefined();
    expect(model.speed).toBeUndefined();
    expect(model.hasMeasuredSpeed).toBe(false);
  });

  it('says the speed was not reported rather than showing a zero nobody measured', () => {
    expect(model.speedLabel).toBe('Speed not reported');
    expect(model.speedLabel).not.toContain('0');
    expect(model.isOn).toBe(true);
  });
});

describe('buildFanCardModel: entities that cannot be reached', () => {
  it('marks an unavailable fan offline and offers no controls it cannot send', () => {
    const model = buildFanCardModel({
      widget,
      liveEntity: {
        state: 'unavailable',
        supportedFeatures: CEILING_FAN_FEATURES,
        rawAttributes: { supported_features: CEILING_FAN_FEATURES },
      },
      locale: 'en',
    });
    expect(model.isAvailable).toBe(false);
    expect(model.tone).toBe('offline');
    expect(model.caption).toBe('Entity unreachable');
  });
});

describe('fan speed mapping', () => {
  it('derives the speed count from the step Home Assistant publishes', () => {
    expect(resolveFanSpeedCount({ percentage_step: 16.666666666666668 })).toBe(6);
    expect(resolveFanSpeedCount({ percentage_step: 33.333333333333336 })).toBe(3);
    expect(resolveFanSpeedCount({ percentage_step: 1 })).toBe(100);
    expect(resolveFanSpeedCount({})).toBeUndefined();
  });

  it('round trips every detent of a six-speed fan through the values HA itself uses', () => {
    // ordered_list_item_to_percentage floors, percentage_to_ordered_list_item
    // ceils. Sending anything else lands the fan on a neighbouring speed.
    const expected = [0, 16, 33, 50, 66, 83, 100];
    for (let speed = 0; speed <= 6; speed += 1) {
      const percentage = fanSpeedToPercentage(speed, 6);
      expect(percentage).toBe(expected[speed]);
      expect(fanPercentageToSpeed(percentage, 6)).toBe(speed);
    }
  });

  it('never rounds a requested speed up into the next one', () => {
    // 17 would be the naive `index * percentage_step` for speed 1, and it maps
    // back to speed 2.
    expect(fanPercentageToSpeed(17, 6)).toBe(2);
    expect(fanSpeedToPercentage(1, 6)).toBe(16);
  });
});

describe('percentage fans', () => {
  it('drops the detents once the fan has more steps than a control can show', () => {
    const model = buildFanCardModel({
      widget,
      liveEntity: {
        state: 'on',
        supportedFeatures: FAN_FEATURE_SET_SPEED,
        rawAttributes: {
          supported_features: FAN_FEATURE_SET_SPEED,
          percentage: 42,
          percentage_step: 1,
        },
      },
      locale: 'en',
    });
    expect(model.speedCount).toBe(100);
    expect(model.usesSpeedDetents).toBe(false);
    expect(model.speed).toBe(42);
  });
});

describe('fan feature flags', () => {
  it('keeps every declared bit independent of the others', () => {
    const speedOnly = buildFanCardModel({
      widget,
      liveEntity: {
        state: 'on',
        supportedFeatures: FAN_FEATURE_SET_SPEED,
        rawAttributes: { supported_features: FAN_FEATURE_SET_SPEED, percentage: 50, percentage_step: 25 },
      },
      locale: 'en',
    });
    expect(speedOnly.supportsSetSpeed).toBe(true);
    expect(speedOnly.supportsPresetMode).toBe(false);
    expect(speedOnly.supportsDirection).toBe(false);
    expect(speedOnly.supportsOscillate).toBe(false);
    // No TURN_ON or TURN_OFF flag at all means the integration predates them,
    // so the toggle stays.
    expect(speedOnly.supportsToggle).toBe(true);

    const presetOnly = buildFanCardModel({
      widget,
      liveEntity: {
        state: 'on',
        supportedFeatures: FAN_FEATURE_PRESET_MODE,
        rawAttributes: {
          supported_features: FAN_FEATURE_PRESET_MODE,
          preset_modes: ['auto'],
          preset_mode: 'auto',
          // Present in the attributes, but SET_SPEED was not declared.
          percentage: 40,
          percentage_step: 20,
        },
      },
      locale: 'en',
    });
    expect(presetOnly.supportsPresetMode).toBe(true);
    expect(presetOnly.supportsSetSpeed).toBe(false);
    expect(presetOnly.percentage).toBeUndefined();
    expect(presetOnly.speedCount).toBeUndefined();

    const directionOnly = buildFanCardModel({
      widget,
      liveEntity: {
        state: 'on',
        supportedFeatures: FAN_FEATURE_DIRECTION,
        rawAttributes: {
          supported_features: FAN_FEATURE_DIRECTION,
          direction: 'reverse',
          // Present in the attributes, but OSCILLATE was not declared.
          oscillating: true,
        },
      },
      locale: 'en',
    });
    expect(directionOnly.supportsDirection).toBe(true);
    expect(directionOnly.direction).toBe('reverse');
    expect(directionOnly.supportsOscillate).toBe(false);
    expect(directionOnly.oscillating).toBeUndefined();
  });
});
