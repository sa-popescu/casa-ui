// What the compact Home takes from the board, and what its tiles take from
// the page that draws them.
import type { ReactNode } from 'react';
import type { HomeAttentionItem } from '../../components/homeAttention/homeAttentionEngine';
import type { HaArea } from '../../services/haAreas';
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import type { HomeHeroProps } from './showcase/HomeHero';
import type { LightsRegistry } from './showcase/lightsModel';
import type { TileConnection } from './tileModel';

export type CompactHomeEditing = {
  canEdit: boolean;
  isEditing: boolean;
  isBusy: boolean;
  hasUnsavedChanges: boolean;
  statusLabel?: string;
  onEnter: () => void;
  onDone: () => void;
  onDiscard: () => void;
  onRegenerate?: () => void;
  onUpdateWidget: (id: string, updater: (widget: Widget) => Widget) => void;
  onRemoveWidget: (id: string) => void;
  // Opens the full card settings (entity, codes, labels) for one tile.
  onConfigureWidget?: (id: string) => void;
  // Opens the weather settings (service, unit, forecast).
  onConfigureWeather?: () => void;
};

export type CompactHomeProps = {
  sections: DashboardSection[];
  widgets: Widget[];
  states: HaEntityStateMap;
  areas: HaArea[];
  hiddenEntityIds?: ReadonlySet<string>;
  // Home Assistant's connection: tiles wait while loading, never toggle offline.
  connection?: TileConnection;
  isPhone: boolean;
  // "Lalelelor 12 · Etaj 9": where this Home is. Phones show it under the title.
  placeLabel?: string;
  attentionItems: HomeAttentionItem[];
  activityBadge: number;
  user: { name: string; avatarUrl?: string; onOpen: () => void };
  editing: CompactHomeEditing;
  onToggleTile: (widget: Widget) => void;
  onOpenTile: (widget: Widget) => void;
  onClimateStep: (widget: Widget, nextSetpoint: number) => void;
  onOpenRoom: (areaId: string | null) => void;
  onOpenActivity: () => void;
  // Absent when this installation has no baby camera set up.
  onOpenBaby?: () => void;
  onOpenWeather: () => void;
  // The house mode buttons (compact/modes), beside the glance row.
  modes?: ReactNode;
  // Home Assistant's websocket caller, for the hero's forecast.
  callApi?: HomeHeroProps['callApi'];
  // Switches several lights at once through the board's command coordinator
  // ("all off" and its undo). Without it each light toggles like its tile.
  onSetLightsPower?: (widgets: Widget[], on: boolean) => void;
  // The power the house draws right now, as a glance card (HomePowerGlance);
  // absent or empty when the board does not know it.
  power?: ReactNode;
  // The family's day, as a glance card (HomeFamilyGlance); absent when the
  // house has no family sensor.
  family?: ReactNode;
  // The lists of a house without a calendar, as a glance card
  // (HomeAgendaGlance); it draws nothing otherwise.
  agenda?: ReactNode;
  // The next events of the house's calendars, as a card under the summary
  // (HomeAgendaCard); it draws nothing in a house without a calendar.
  calendar?: ReactNode;
  // The entity and device registries: the Lights panel lists every light Home
  // Assistant knows by its room, leaving out hidden, disabled, settings and
  // diagnostics. Without them it lists the lights on Home's cards.
  lightRegistry?: LightsRegistry;
  // Opens the compact detail of an entity that has no card on Home.
  onOpenEntity?: (entityId: string) => void;
};

// What a tile needs from the page drawing it. Rooms draws its devices with
// this same component, so both pages switch and describe them alike.
export type TileActions = Pick<CompactHomeProps, 'connection' | 'onToggleTile' | 'onOpenTile' | 'onClimateStep'>;
