// The shapes the dashboard generator takes in, gives back and works with.
import type { DashboardSection, Widget, WidgetKind } from '../../types/dashboardModels';
import type { HaArea } from '../haAreas';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../haRegistryPresentation';

/** Anything richer than this would couple the generator to the widget runtime. */
export type GeneratorEntityState = {
  state: string;
  rawAttributes?: Record<string, unknown>;
};

export type DashboardGeneratorInput = {
  areas: readonly HaArea[];
  devices: readonly HaDeviceRegistryEntry[];
  entities: readonly HaEntityRegistryEntry[];
  states: Readonly<Record<string, GeneratorEntityState | undefined>>;
  /**
   * The areas of the property the user is looking at. `null` means "every area
   * this instance has", which is the right answer only when the instance holds
   * a single home.
   */
  allowedAreaIds?: readonly string[] | null;
};

export type GeneratedRoom = {
  areaId: string;
  name: string;
  sectionId: string;
  cardCount: number;
  /** Deduplicated, in the order the cards appear. Drives the summary copy. */
  kinds: WidgetKind[];
};

export type DashboardGeneratorPlan = {
  sections: DashboardSection[];
  widgets: Widget[];
  rooms: GeneratedRoom[];
  /** Areas inside the scope that produced nothing. Named, never silently lost. */
  emptyAreaNames: string[];
  cardCount: number;
  /**
   * Cards that would have been placed but for an entity Home Assistant reports
   * as unavailable. Counted per card slot, not per entity, so a camera with a
   * dead SD stream and a live HD stream does not count as held back.
   */
  skippedUnavailableCount: number;
};

/** One entity that may become a card. */
export type Candidate = {
  entity: HaEntityRegistryEntry;
  domain: string;
  deviceId: string | null;
  kind: WidgetKind;
  title: string;
  /** Only set for readings; drives priority and per-class deduplication. */
  deviceClass: string | null;
};
