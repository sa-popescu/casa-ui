import type { ComponentType } from 'react';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityStateMap } from '../../../types/ha';
import { ActionsPanel } from '../actions/ActionsPanel';
import type { ReplacedDates } from '../consumables/consumableModel';
import { ConsumablesPanel } from '../consumables/ConsumablesPanel';
import type { BlockType } from '../profiles/profileCatalogue';
import type { RunService } from './applianceControls';
import type { Appliance } from './applianceModel';
import { ClimatePanel, FanPanel, FeederPanel, FridgePanel, HumidifierPanel, PlugPanel, ReadingsPanel } from './AppliancePanels';
import { LitterPanel } from './LitterPanel';
import { TvPanel } from './TvPanel';

// The icons have a file of their own (the actions draw them too); they are
// still read from here by the pages that did before.
export { PROFILE_ICONS, profileIcon } from './profileIcons';

/**
 * What draws each block a profile may put on a page. The names are in
 * profileCatalogue.ts, with which slots each block draws.
 */

export type BlockProps = {
  appliance: Appliance;
  states: HaEntityStateMap;
  run: RunService;
  callApi?: DashboardHaApiCaller;
  // The TV's channels page, where the house has one.
  onOpenChannels?: () => void;
  // A Home Assistant administrator: may press the actions kept for administrators.
  isHaAdmin?: boolean;
  // When the consumables were last replaced, from the integration's sensor.
  consumableDates?: ReplacedDates;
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
  actions: ActionsPanel,
  consumables: ConsumablesPanel,
};
