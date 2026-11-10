// The tables the dashboard generator decides by: what a device is for, which
// domain becomes which card, which readings earn one, and the order and the
// size of the cards in a room.
import type { WidgetKind } from '../../types/dashboardModels';

/**
 * What a device is *for*, most specific first. The winner decides which single
 * card the device contributes; everything else it exposes is an accessory of
 * that thing rather than a thing of its own.
 *
 * A humidifier and a water heater rank above their `switch` accessories: one
 * represented by its "Display" toggle would be a worse answer than its own
 * card. A valve and a siren rank above `switch` for the same reason, below
 * everything that already had a card, so no existing device changes card.
 * Buttons, selects and numbers come last: they are a device's card only when
 * the device has nothing else (a pet feeder's "Feed").
 */
export const DEVICE_PRIMARY_DOMAIN_RANKING: readonly string[] = [
  'alarm_control_panel',
  'climate',
  'water_heater',
  'humidifier',
  'vacuum',
  'camera',
  'media_player',
  'cover',
  'valve',
  'lock',
  'fan',
  'light',
  'siren',
  'switch',
  'input_boolean',
  'button',
  'input_button',
  'select',
  'input_select',
  'number',
  'input_number',
  'scene',
  'script',
];

/**
 * The one accessory worth its own card. A ceiling fan registers `fan` and
 * `light` on the same device and both are reached for independently; every
 * other secondary control on a device (a camera's privacy switch, an air
 * conditioner's "X-Fan" toggle, a pet feeder's indicator lamp) belongs inside
 * the primary card's detail view, not on the canvas.
 */
export const SECONDARY_DOMAINS_BY_PRIMARY: Readonly<Record<string, readonly string[]>> = {
  fan: ['light'],
};

export const CONTROL_DOMAIN_TO_KIND: Readonly<Record<string, WidgetKind>> = {
  light: 'light',
  switch: 'switch',
  climate: 'climate',
  camera: 'camera',
  media_player: 'media',
  alarm_control_panel: 'alarm',
  vacuum: 'vacuum',
  lock: 'lock',
  cover: 'cover',
  fan: 'fan',
  input_boolean: 'switch',
  humidifier: 'humidifier',
  water_heater: 'water_heater',
  valve: 'valve',
  siren: 'siren',
  input_number: 'number',
  number: 'number',
  input_select: 'select',
  select: 'select',
  // One tap runs them.
  scene: 'action',
  script: 'action',
  button: 'action',
  input_button: 'action',
};

/**
 * Readings a person actually reads off a wall. Everything outside this list —
 * data rates, packet counters, signal strength, uptime, external IP — is real
 * data that belongs on a diagnostics surface, not on the home screen.
 */
export const SENSOR_READING_DEVICE_CLASSES: readonly string[] = [
  'temperature',
  'humidity',
  'illuminance',
  'carbon_dioxide',
  'carbon_monoxide',
  'pm25',
  'pm10',
  'volatile_organic_compounds',
  'aqi',
  'power',
  'energy',
  'water',
  'gas',
  'pressure',
  'moisture',
];

export const BINARY_SENSOR_READING_DEVICE_CLASSES: readonly string[] = [
  'motion',
  'occupancy',
  'presence',
  'door',
  'window',
  'garage_door',
  'opening',
  'smoke',
  'gas',
  'carbon_monoxide',
  'moisture',
  'problem',
  'safety',
];

/** Reading priority inside a room, so the cap keeps the useful two. */
export const READING_DEVICE_CLASS_PRIORITY: readonly string[] = [
  'motion',
  'occupancy',
  'presence',
  'door',
  'window',
  'opening',
  'smoke',
  'gas',
  'carbon_monoxide',
  'moisture',
  'safety',
  'problem',
  'temperature',
  'humidity',
  'carbon_dioxide',
  'pm25',
  'pm10',
  'volatile_organic_compounds',
  'aqi',
  'illuminance',
  'power',
  'energy',
  'water',
  'pressure',
  'garage_door',
];

/**
 * Card order inside a room. Lighting first because it is what a hand reaches
 * for on entering; cameras last among the controls because they are the tallest
 * card and would otherwise push everything below the fold; settings and
 * scenes after the devices, so they never crowd one out of a full room;
 * readings after all of them.
 */
export const CARD_KIND_ORDER: readonly WidgetKind[] = [
  'light',
  'switch',
  'climate',
  'humidifier',
  'water_heater',
  'fan',
  'cover',
  'valve',
  'lock',
  'media',
  'vacuum',
  'alarm',
  'siren',
  'camera',
  'select',
  'number',
  'action',
  'sensor',
];

/** Sizes copied from the catalog's own defaults so a generated card is an ordinary card. */
export const CARD_SIZE_BY_KIND: Readonly<Record<WidgetKind, { w: number; h: number }>> = {
  light: { w: 2, h: 1 },
  switch: { w: 2, h: 1 },
  climate: { w: 2, h: 2 },
  camera: { w: 2, h: 3 },
  sensor: { w: 1, h: 1 },
  media: { w: 3, h: 3 },
  alarm: { w: 2, h: 2 },
  vacuum: { w: 2, h: 2 },
  lock: { w: 1, h: 1 },
  cover: { w: 2, h: 1 },
  fan: { w: 2, h: 3 },
  members: { w: 3, h: 2 },
  action: { w: 2, h: 1 },
  number: { w: 2, h: 1 },
  select: { w: 2, h: 1 },
  humidifier: { w: 2, h: 2 },
  water_heater: { w: 2, h: 2 },
  valve: { w: 2, h: 1 },
  siren: { w: 2, h: 1 },
};
