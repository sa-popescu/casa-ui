/**
 * Two tables keyed by Home Assistant domain: the icon an entity of that
 * domain gets in the builder, and the service the builder calls on it when it
 * is picked as an action. A domain missing from ACTION_VERBS cannot be an
 * action.
 */
import type { TranslationKey } from '../../../i18n/translations';

export const DOMAIN_ICON: Record<string, string> = {
  alarm_control_panel: 'Siren',
  automation: 'Sparkles',
  binary_sensor: 'DoorOpen',
  climate: 'Thermometer',
  cover: 'DoorOpen',
  device_tracker: 'PersonStanding',
  fan: 'Wind',
  input_boolean: 'Power',
  light: 'Lightbulb',
  lock: 'Lock',
  media_player: 'Power',
  person: 'PersonStanding',
  scene: 'Sparkles',
  script: 'Sparkles',
  sensor: 'Sparkles',
  sun: 'Sunset',
  switch: 'Power',
};

// What the builder can do to an entity of a domain: one entry per verb, each
// its own option in the action picker ("Turn on the hall light", "Turn off
// the hall light"). The label key takes {label}, the entity's name; a verb
// with a value (a thermostat's target) also takes {value}.
export type ActionVerb = {
  verb: string;
  serviceName: string;
  labelKey: TranslationKey;
  serviceData?: Record<string, unknown>;
  valueKind?: 'temperature';
};

export const DEFAULT_TARGET_TEMPERATURE = 22;

const onOff = (onKey: TranslationKey, offKey: TranslationKey): ActionVerb[] => [
  { verb: 'on', serviceName: 'turn_on', labelKey: onKey },
  { verb: 'off', serviceName: 'turn_off', labelKey: offKey },
];

export const ACTION_VERBS: Record<string, ActionVerb[]> = {
  automation: [
    {
      verb: 'run',
      serviceName: 'trigger',
      labelKey: 'automations.action.run',
      serviceData: { skip_condition: false },
    },
  ],
  climate: [
    {
      verb: 'temperature',
      serviceName: 'set_temperature',
      labelKey: 'automations.action.setTemperature',
      valueKind: 'temperature',
      serviceData: { temperature: DEFAULT_TARGET_TEMPERATURE },
    },
    { verb: 'off', serviceName: 'turn_off', labelKey: 'automations.action.turnOff' },
  ],
  cover: [
    { verb: 'open', serviceName: 'open_cover', labelKey: 'automations.action.open' },
    { verb: 'close', serviceName: 'close_cover', labelKey: 'automations.action.close' },
  ],
  fan: onOff('automations.action.turnOn', 'automations.action.turnOff'),
  input_boolean: onOff('automations.action.turnOn', 'automations.action.turnOff'),
  light: onOff('automations.action.lightOn', 'automations.action.lightOff'),
  lock: [
    { verb: 'lock', serviceName: 'lock', labelKey: 'automations.action.lock' },
    { verb: 'unlock', serviceName: 'unlock', labelKey: 'automations.action.unlock' },
  ],
  media_player: [
    { verb: 'play_pause', serviceName: 'media_play_pause', labelKey: 'automations.action.playPause' },
    { verb: 'pause', serviceName: 'media_pause', labelKey: 'automations.action.pause' },
    { verb: 'off', serviceName: 'turn_off', labelKey: 'automations.action.turnOff' },
  ],
  scene: [{ verb: 'on', serviceName: 'turn_on', labelKey: 'automations.action.scene' }],
  script: [{ verb: 'on', serviceName: 'turn_on', labelKey: 'automations.action.run' }],
  switch: onOff('automations.action.turnOn', 'automations.action.turnOff'),
};
