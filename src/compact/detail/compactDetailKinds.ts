import type { Widget } from '../../types/dashboardModels';

/*
 * Which cards and entities open a compact detail sheet. Kept apart from the
 * sheet itself (CompactDeviceSheet.tsx), which is loaded only when a detail
 * first opens: the shell asks these questions on every tap.
 */

// The device kinds with a compact detail.
const COMPACT_KINDS = new Set<Widget['kind']>([
  'climate',
  'light',
  'switch',
  'fan',
  'cover',
  'media',
  'vacuum',
  'sensor',
  'action',
  'number',
  'select',
  'humidifier',
  'water_heater',
  'valve',
  'siren',
  'lock',
  'alarm',
  'camera',
]);

export function hasCompactDetail(widget: Widget | null | undefined): widget is Widget {
  return Boolean(widget && COMPACT_KINDS.has(widget.kind));
}

const COMPACT_KIND_BY_DOMAIN: Record<string, Widget['kind']> = {
  media_player: 'media',
  light: 'light',
  switch: 'switch',
  input_boolean: 'switch',
  fan: 'fan',
  climate: 'climate',
  cover: 'cover',
  vacuum: 'vacuum',
  sensor: 'sensor',
  binary_sensor: 'sensor',
  scene: 'action',
  script: 'action',
  button: 'action',
  input_button: 'action',
  number: 'number',
  input_number: 'number',
  select: 'select',
  input_select: 'select',
  humidifier: 'humidifier',
  water_heater: 'water_heater',
  valve: 'valve',
  siren: 'siren',
  lock: 'lock',
  alarm_control_panel: 'alarm',
  camera: 'camera',
};

// The compact detail kind for an entity that has no card on Home (a player
// with no room, say), or undefined when it has none.
export function compactKindForEntity(entityId: string): Widget['kind'] | undefined {
  return COMPACT_KIND_BY_DOMAIN[entityId.split('.')[0]!];
}
