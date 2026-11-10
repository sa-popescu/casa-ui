import type { ComponentType } from 'react';
import {
  AirVent,
  Bot,
  Cat,
  Coffee,
  Cpu,
  Droplets,
  Fan,
  Heater,
  Lamp,
  Microwave,
  PawPrint,
  Plug,
  Refrigerator,
  Sparkles,
  Thermometer,
  Tv,
  WashingMachine,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityStateMap } from '../../../types/ha';
import type { BlockType, IconName } from '../profiles/profileCatalogue';
import type { RunService } from './applianceControls';
import type { Appliance } from './applianceModel';
import { ClimatePanel, FanPanel, FeederPanel, FridgePanel, HumidifierPanel, PlugPanel, ReadingsPanel } from './AppliancePanels';
import { LitterPanel } from './LitterPanel';
import { TvPanel } from './TvPanel';

/**
 * What draws each block a profile may put on a page, and each icon it may
 * give its cards. The names are in profileCatalogue.ts, with which slots each
 * block draws.
 */

export type BlockProps = {
  appliance: Appliance;
  states: HaEntityStateMap;
  run: RunService;
  callApi?: DashboardHaApiCaller;
  // The TV's channels page, where the house has one.
  onOpenChannels?: () => void;
};

export const APPLIANCE_BLOCKS: Record<BlockType, ComponentType<BlockProps>> = {
  climate: ClimatePanel,
  humidifier: HumidifierPanel,
  fan: FanPanel,
  tv: TvPanel,
  litter: LitterPanel,
  feeder: FeederPanel,
  fridge: FridgePanel,
  plug: PlugPanel,
  readings: ReadingsPanel,
};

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
};

export function profileIcon(name: string): LucideIcon {
  return PROFILE_ICONS[name as IconName] ?? Cpu;
}
