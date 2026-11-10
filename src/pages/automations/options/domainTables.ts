/**
 * Two tables keyed by Home Assistant domain: the icon an entity of that
 * domain gets in the builder, and the service the builder calls on it when it
 * is picked as an action. A domain missing from ACTION_SERVICE cannot be an
 * action.
 */

export const DOMAIN_ICON: Record<string, string> = {
  alarm_control_panel: 'Siren',
  automation: 'Sparkles',
  binary_sensor: 'DoorOpen',
  climate: 'Thermometer',
  cover: 'DoorOpen',
  device_tracker: 'PersonStanding',
  fan: 'Wind',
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

type ActionService = {
  serviceName: string;
  serviceData: (entityId: string) => Record<string, unknown>;
};

export const ACTION_SERVICE: Record<string, ActionService> = {
  automation: {
    serviceName: 'trigger',
    serviceData: (entityId) => ({ entity_id: entityId, skip_condition: false }),
  },
  climate: {
    serviceName: 'set_temperature',
    serviceData: (entityId) => ({ entity_id: entityId, temperature: 22 }),
  },
  fan: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  light: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  lock: {
    serviceName: 'unlock',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  media_player: {
    serviceName: 'media_play_pause',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  scene: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  script: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
  switch: {
    serviceName: 'turn_on',
    serviceData: (entityId) => ({ entity_id: entityId }),
  },
};
