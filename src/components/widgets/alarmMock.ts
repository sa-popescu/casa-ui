import type { MockEntityState } from '../../types/ha';
import { translateForLocale, type AppLocale } from '../../i18n/I18nProvider';
import {
  ALARM_FEATURE_ARM_AWAY,
  ALARM_FEATURE_ARM_CUSTOM_BYPASS,
  ALARM_FEATURE_ARM_HOME,
  ALARM_FEATURE_ARM_NIGHT,
  ALARM_FEATURE_ARM_VACATION,
  ALARM_FEATURE_TRIGGER,
} from '../../utils/alarmUtils';

export const HOME_ALARM_MOCK_ENTITY_ID = 'alarm_control_panel.home_alarm';

export const HOME_ALARM_MOCK_FEATURES =
  ALARM_FEATURE_ARM_HOME |
  ALARM_FEATURE_ARM_AWAY |
  ALARM_FEATURE_ARM_NIGHT |
  ALARM_FEATURE_TRIGGER |
  ALARM_FEATURE_ARM_CUSTOM_BYPASS |
  ALARM_FEATURE_ARM_VACATION;

// Demo data is also built outside React (tests, module setup), so the locale is a
// plain parameter instead of a hook and defaults to the application default.
export function createHomeAlarmMock(locale: AppLocale = 'en'): MockEntityState {
  return {
    state: 'disarmed',
    stateLabel: 'disarmed',
    toggleOn: false,
    supportedFeatures: HOME_ALARM_MOCK_FEATURES,
    rawAttributes: {
      friendly_name: translateForLocale(locale, 'surface.mock.alarmName'),
      supported_features: HOME_ALARM_MOCK_FEATURES,
      code_arm_required: false,
      code_format: 'number',
      changed_by: 'Dashboard Demo',
    },
  };
}
