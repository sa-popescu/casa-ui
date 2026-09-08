import { beforeEach, describe, expect, it } from 'vitest';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import {
  ALARM_FEATURE_ARM_AWAY,
  ALARM_FEATURE_ARM_CUSTOM_BYPASS,
  ALARM_FEATURE_ARM_HOME,
  ALARM_FEATURE_ARM_NIGHT,
  ALARM_FEATURE_ARM_VACATION,
  ALARM_FEATURE_TRIGGER,
} from '../../utils/alarmUtils';
import { buildAlarmCardModel, resolveAlarmModeOptions } from './alarmCardModel';

// Fixture owned by this test: a Home Assistant alarm panel exposing every mode.
const ALL_ALARM_FEATURES =
  ALARM_FEATURE_ARM_HOME |
  ALARM_FEATURE_ARM_AWAY |
  ALARM_FEATURE_ARM_NIGHT |
  ALARM_FEATURE_TRIGGER |
  ALARM_FEATURE_ARM_CUSTOM_BYPASS |
  ALARM_FEATURE_ARM_VACATION;

function createAlarmEntity(): MockEntityState {
  return {
    state: 'disarmed',
    stateLabel: 'disarmed',
    toggleOn: false,
    supportedFeatures: ALL_ALARM_FEATURES,
    rawAttributes: {
      friendly_name: 'Allarme Casa',
      supported_features: ALL_ALARM_FEATURES,
      code_arm_required: false,
      code_format: 'number',
    },
  };
}

import { initializeWidgetSecrets, setWidgetSecrets } from '../../services/widgetSecrets';

const widget: Widget = {
  id: 'alarm.test',
  kind: 'alarm',
  title: 'Allarme test',
  entityId: 'alarm_control_panel.home_alarm',
  status: 'disarmed',
  isOn: false,
  layout: { i: 'alarm.test', x: 0, y: 0, w: 3, h: 3 },
};

describe('alarm card model', () => {
  beforeEach(() => {
    window.localStorage.clear();
    initializeWidgetSecrets(window.localStorage);
  });
  it('resolves every supported mode and a safe fallback set', () => {
    expect(resolveAlarmModeOptions(ALL_ALARM_FEATURES).map((mode) => mode.id)).toEqual([
      'home',
      'away',
      'night',
      'vacation',
      'custom_bypass',
    ]);
    expect(resolveAlarmModeOptions(undefined).map((mode) => mode.id)).toEqual(['home', 'away', 'night']);
  });

  it('maps disarmed, armed, transitioning and triggered states to safe actions', () => {
    const entity = createAlarmEntity();
    expect(buildAlarmCardModel(widget, entity).primaryAction).toBe('select-mode');
    expect(buildAlarmCardModel(widget, { ...entity, state: 'armed_home' })).toMatchObject({
      tone: 'home',
      primaryAction: 'disarm',
      activeMode: 'home',
    });
    expect(buildAlarmCardModel(widget, { ...entity, state: 'arming' })).toMatchObject({
      isTransitioning: true,
      primaryAction: 'none',
    });
    expect(buildAlarmCardModel(widget, { ...entity, state: 'triggered' })).toMatchObject({
      isTriggered: true,
      tone: 'danger',
      primaryAction: 'disarm',
    });
    expect(buildAlarmCardModel(widget, { ...entity, state: 'unavailable' }).primaryAction).toBe('none');
    expect(buildAlarmCardModel(widget, { ...entity, supportedFeatures: 0, rawAttributes: { supported_features: 0 } }).primaryAction).toBe('none');
  });

  it('separates Home Assistant arm code from local disarm protection', () => {
    const entity = createAlarmEntity();
    setWidgetSecrets(widget.id, { alarmUnlockCode: '1234' }, window.localStorage);
    const localModel = buildAlarmCardModel(
      { ...widget, alarmRequireAuthToDisarm: true },
      entity,
    );
    expect(localModel.armActionLocked).toBe(false);
    expect(localModel.disarmActionLocked).toBe(true);

    setWidgetSecrets(widget.id, { alarmUnlockCode: '' }, window.localStorage);
    const haCodeModel = buildAlarmCardModel(widget, {
      ...entity,
      rawAttributes: {
        ...entity.rawAttributes,
        code_arm_required: true,
      },
    });
    expect(haCodeModel.armActionLocked).toBe(true);
    expect(haCodeModel.disarmActionLocked).toBe(false);
  });
});
