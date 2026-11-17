import {
  AirVent,
  Bell,
  Bot,
  Cat,
  Coffee,
  Cpu,
  Droplets,
  Fan,
  Heater,
  Lamp,
  Microwave,
  Moon,
  PawPrint,
  Play,
  Plug,
  Power,
  Refrigerator,
  RefreshCw,
  Scale,
  Sparkles,
  Sun,
  Thermometer,
  Timer,
  Tv,
  WashingMachine,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { IconName } from '../profiles/profileCatalogue';

/**
 * What draws each icon a profile may give its cards and an action its
 * button. The names are in profileCatalogue.ts; a test keeps both the same.
 */
export const PROFILE_ICONS: Record<IconName, LucideIcon> = {
  'air-vent': AirVent,
  tv: Tv,
  cat: Cat,
  droplets: Droplets,
  fan: Fan,
  'paw-print': PawPrint,
  plug: Plug,
  refrigerator: Refrigerator,
  sparkles: Sparkles,
  cpu: Cpu,
  'washing-machine': WashingMachine,
  microwave: Microwave,
  heater: Heater,
  lamp: Lamp,
  coffee: Coffee,
  bot: Bot,
  thermometer: Thermometer,
  zap: Zap,
  waves: Waves,
  wind: Wind,
  play: Play,
  power: Power,
  refresh: RefreshCw,
  timer: Timer,
  sun: Sun,
  moon: Moon,
  scale: Scale,
  bell: Bell,
};

export function profileIcon(name: string): LucideIcon {
  return PROFILE_ICONS[name as IconName] ?? Cpu;
}
