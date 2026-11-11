// The icon of a tile when its state does not choose one: by sensor device
// class, and by the kind of the widget.
import {
  Activity,
  AlarmSmoke,
  Blinds,
  Bot,
  Camera,
  DoorOpen,
  Droplet,
  Droplets,
  Fan,
  Flame,
  Gauge,
  Lightbulb,
  ListChecks,
  Lock,
  MousePointerClick,
  Power,
  ScrollText,
  ShowerHead,
  Shield,
  Siren,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Thermometer,
  Tv,
  Waves,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityState } from '../../../types/ha';
import { stringAttribute } from './tileAttributes';

export const SENSOR_ICONS: Record<string, LucideIcon> = {
  temperature: Thermometer,
  humidity: Droplet,
  moisture: Droplet,
  illuminance: Sun,
  power: Zap,
  energy: Zap,
  motion: Activity,
  occupancy: Activity,
  presence: Activity,
  door: DoorOpen,
  window: DoorOpen,
  opening: DoorOpen,
  garage_door: DoorOpen,
  smoke: AlarmSmoke,
  gas: AlarmSmoke,
  carbon_monoxide: AlarmSmoke,
};

export function iconForWidget(widget: Widget, entity: HaEntityState | undefined): LucideIcon {
  switch (widget.kind) {
    case 'light':
      return Lightbulb;
    case 'switch':
      return Power;
    case 'fan':
      return Fan;
    case 'climate':
      return Snowflake;
    case 'media':
      return Tv;
    case 'cover':
      return Blinds;
    case 'lock':
      return Lock;
    case 'vacuum':
      return Bot;
    case 'alarm':
      return Shield;
    case 'camera':
      return Camera;
    case 'sensor':
      return SENSOR_ICONS[stringAttribute(entity, 'device_class') ?? ''] ?? Gauge;
    case 'action': {
      const domain = widget.entityId.split('.')[0];
      return domain === 'scene' ? Sparkles : domain === 'script' ? ScrollText : MousePointerClick;
    }
    case 'number':
      return SlidersHorizontal;
    case 'select':
      return ListChecks;
    case 'humidifier':
      return Droplets;
    case 'water_heater':
      return ShowerHead;
    case 'valve':
      return stringAttribute(entity, 'device_class') === 'gas' ? Flame : Waves;
    case 'siren':
      return Siren;
    default:
      return Gauge;
  }
}
