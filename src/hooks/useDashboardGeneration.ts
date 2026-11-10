import React from 'react';
import { useI18n } from '../i18n/I18nProvider';
import type { HaArea } from '../services/haAreas';
import { useEntityStates } from './useHaEntities';
import { useHaRegistries } from './useHaRegistries';
import { useRoomProperties } from './useRoomProperties';
import type { DashboardLayoutConfiguration } from '../services/dashboardConfigurationRepository';
import { generateDashboardPlan } from '../services/dashboardGenerator';
import type { DashboardGeneratorInput, DashboardGeneratorPlan } from '../services/generator/generatorTypes';
import { applyGeneratedPlan, isPlaceholderDashboard } from '../services/dashboardGeneration';
import type { HaEntityStore } from '../services/haEntityStore';
import type { DashboardHaApiCaller } from '../services/haDashboardConfigurationRepository';
import type { HaRegistryKind } from '../services/haRegistryService';
import type { PropertyFloorInput } from '../services/roomProperties';
import type { HaEntityStateMap } from '../types/ha';

/**
 * Builds Home out of the rooms Home Assistant already describes.
 *
 * Two entry points, one rule each:
 *
 * - An empty Home, meaning no section and no card bound to an entity, is built
 *   and saved without asking, once per page load. There is nothing to protect.
 * - In edit mode the toolbar can rebuild the generated sections. That goes
 *   through the editor's own history, so it can be undone, and it is saved
 *   when edit mode is left, like any other edit.
 *
 * The scope is the home selected on the Rooms page. With two homes on one
 * instance, one Home page for both would be two apartments pretending to be
 * one building. The registries come from the registry service and the states
 * from the store, read when a plan is made.
 */

type Translate = ReturnType<typeof useI18n>['t'];

type UseDashboardGenerationOptions = {
  canEditDashboard: boolean;
  canManageRooms: boolean;
  isConnected: boolean;
  callApi?: DashboardHaApiCaller;
  areas: readonly HaArea[];
  store: HaEntityStore;
  layout: DashboardLayoutConfiguration;
  /** The authoritative layout has been loaded from Home Assistant and can be written. */
  persistenceReady: boolean;
  isEditMode: boolean;
  onApply: (layout: DashboardLayoutConfiguration) => void;
  onPublish: (layout: DashboardLayoutConfiguration) => Promise<{ ok: boolean }>;
  /** Opens an editor-history transaction, so a rebuild in edit mode can be undone. */
  onBeginEdit: () => void;
  onNotify: (kind: 'info' | 'alert', message: string) => void;
};

const GENERATION_REGISTRIES: readonly HaRegistryKind[] = ['entity', 'device', 'floor'];

function parseFloors(payload: unknown): PropertyFloorInput[] {
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((entry): PropertyFloorInput[] => {
    if (!entry || typeof entry !== 'object') return [];
    const record = entry as Record<string, unknown>;
    const floorId = typeof record.floor_id === 'string' ? record.floor_id.trim() : '';
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!floorId || !name) return [];
    const aliases = Array.isArray(record.aliases)
      ? record.aliases.filter((alias): alias is string => typeof alias === 'string' && alias.trim().length > 0)
      : undefined;
    return [{ floor_id: floorId, name, aliases, level: typeof record.level === 'number' ? record.level : null }];
  });
}

function describePlan(plan: DashboardGeneratorPlan, t: Translate): string {
  const parts = [t('home.generator.done', { rooms: plan.rooms.length, cards: plan.cardCount })];
  if (plan.skippedUnavailableCount > 0) {
    parts.push(t('home.generator.skippedUnavailable', { count: plan.skippedUnavailableCount }));
  }
  if (plan.emptyAreaNames.length > 0) {
    parts.push(t('home.generator.emptyRooms', { names: plan.emptyAreaNames.join(', ') }));
  }
  return parts.join(' ');
}

function selectHasStates(states: HaEntityStateMap) {
  return Object.keys(states).length > 0;
}

export function useDashboardGeneration({
  canEditDashboard,
  canManageRooms,
  isConnected,
  callApi,
  areas,
  store,
  layout,
  persistenceReady,
  isEditMode,
  onApply,
  onPublish,
  onBeginEdit,
  onNotify,
}: UseDashboardGenerationOptions) {
  const { t } = useI18n();
  const autoAttemptedRef = React.useRef(false);
  const { entities: entityRegistry, devices: deviceRegistry, registries } = useHaRegistries(GENERATION_REGISTRIES);
  const floorPayload = registries.floor.payload;
  const floors = React.useMemo(() => parseFloors(floorPayload), [floorPayload]);
  // Without floors every area belongs to one home, which is still the right
  // dashboard for an installation that only has one.
  const floorsLoaded = registries.floor.loaded;

  const propertyAreas = React.useMemo(
    () => areas.map((area) => ({ area_id: area.area_id, floor_id: area.floor_id ?? null })),
    [areas],
  );
  const {
    properties,
    selectedProperty,
    hasLoaded: propertiesLoaded,
  } = useRoomProperties({
    floors,
    areas: propertyAreas,
    haConnected: isConnected,
    canManage: canManageRooms,
    callApi,
  });
  const allowedAreaIds = properties.length > 1 ? selectedProperty?.areaIds ?? null : null;

  // The generator's input as of now: the states are read from the store when
  // a plan is made, not on every change.
  const inputRef = React.useRef<Omit<DashboardGeneratorInput, 'states'>>({
    areas,
    devices: deviceRegistry,
    entities: entityRegistry,
    allowedAreaIds,
  });
  inputRef.current = { areas, devices: deviceRegistry, entities: entityRegistry, allowedAreaIds };
  const buildPlan = React.useCallback(
    () => generateDashboardPlan({ ...inputRef.current, states: store.getSnapshot() }),
    [store],
  );
  const layoutRef = React.useRef(layout);
  layoutRef.current = layout;

  const hasStates = useEntityStates(selectHasStates, Object.is, { store });
  const ready =
    canEditDashboard &&
    isConnected &&
    persistenceReady &&
    floorsLoaded &&
    propertiesLoaded &&
    areas.length > 0 &&
    entityRegistry.length > 0 &&
    deviceRegistry.length > 0 &&
    hasStates;
  const placeholder = isPlaceholderDashboard(layout.sections, layout.widgets);

  const composeAndPublish = React.useCallback(async () => {
    const plan = buildPlan();
    if (plan.cardCount === 0) {
      return;
    }
    const current = layoutRef.current;
    const next = applyGeneratedPlan(
      current,
      plan,
      isPlaceholderDashboard(current.sections, current.widgets) ? 'replace' : 'merge',
    );
    onApply(next);
    try {
      const result = await onPublish(next);
      if (result.ok) {
        onNotify('info', describePlan(plan, t));
      } else {
        console.warn('[CasaUI:generator] Home Assistant did not confirm the generated layout', result);
        onNotify('alert', t('home.generator.saveFailed'));
      }
    } catch (error) {
      console.error('[CasaUI:generator] publishing the generated layout failed', error);
      onNotify('alert', t('home.generator.saveFailed'));
    }
  }, [buildPlan, onApply, onNotify, onPublish, t]);

  React.useEffect(() => {
    if (!ready || isEditMode || !placeholder || autoAttemptedRef.current) return;
    autoAttemptedRef.current = true;
    void composeAndPublish();
  }, [composeAndPublish, isEditMode, placeholder, ready]);

  const regenerate = React.useCallback(() => {
    const plan = buildPlan();
    if (plan.cardCount === 0) {
      onNotify('info', t('home.generator.nothing'));
      return;
    }
    const current = layoutRef.current;
    onBeginEdit();
    onApply(
      applyGeneratedPlan(current, plan, isPlaceholderDashboard(current.sections, current.widgets) ? 'replace' : 'merge'),
    );
    onNotify('info', describePlan(plan, t));
  }, [buildPlan, onApply, onBeginEdit, onNotify, t]);

  return {
    // The home the generated dashboard is for, and its floors, for the
    // compact shell's header.
    selectedProperty,
    floors,
    canRegenerate: ready && isEditMode,
    regenerate,
  };
}
