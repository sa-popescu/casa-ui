// What a sensor tile shows: a binary sensor's meaning for its class, or a
// reading with its unit.
import { Activity, Gauge } from 'lucide-react';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityState } from '../../../types/ha';
import { humanizeOption } from '../../detail/optionLabels';
import { binarySensorLabel } from '../../detail/sensorFormat';
import { stringAttribute } from './tileAttributes';
import { SENSOR_ICONS } from './tileIcons';
import type { FormatNumber, TilePresentation, Translate } from './tileModelTypes';

// Binary sensors whose "on" is something to look at.
const ALERTING_BINARY_CLASSES = new Set(['smoke', 'gas', 'carbon_monoxide', 'moisture', 'problem', 'safety']);
const OPENING_BINARY_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);

export function describeSensor(
  widget: Widget,
  entity: HaEntityState | undefined,
  base: { name: string; isOn: boolean; unavailable: boolean },
  t: Translate,
  format: FormatNumber,
): TilePresentation {
  const deviceClass = stringAttribute(entity, 'device_class') ?? '';
  const icon = SENSOR_ICONS[deviceClass] ?? (widget.entityId.startsWith('binary_sensor.') ? Activity : Gauge);

  if (widget.entityId.startsWith('binary_sensor.')) {
    const on = entity?.state === 'on';
    // "Open", "Detected", "Motion", "Connected": what "on" means for the class.
    const status = binarySensorLabel(deviceClass || undefined, on, t);
    const alerting = ALERTING_BINARY_CLASSES.has(deviceClass) || OPENING_BINARY_CLASSES.has(deviceClass);
    return { ...base, isOn: on, status, tone: on && alerting ? 'warning' : 'off', icon, toggle: null };
  }

  const numeric = typeof entity?.numericValue === 'number' && Number.isFinite(entity.numericValue) ? entity.numericValue : undefined;
  const unit = entity?.unit ?? stringAttribute(entity, 'unit_of_measurement') ?? '';
  const value = numeric !== undefined
    ? `${format(numeric, { maximumFractionDigits: 1 })}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`
    : deviceClass === 'enum' && entity?.state
      ? humanizeOption(entity.state)
      : entity?.stateLabel ?? entity?.state ?? '';
  return { ...base, status: value, tone: 'off', icon, toggle: null, value };
}
