import React from 'react';
import { useI18n } from '../i18n/I18nProvider';
import type { HaArea } from './useHaLiveConnection';
import { useRoomProperties } from './useRoomProperties';
import type { DashboardLayoutConfiguration } from '../services/dashboardConfigurationRepository';
import {
  generateDashboardPlan,
  type DashboardGeneratorInput,
  type DashboardGeneratorPlan,
} from '../services/dashboardGenerator';
import { applyGeneratedPlan, hasGeneratedSections, isPlaceholderDashboard } from '../services/dashboardGeneration';
import type { DashboardHaApiCaller } from '../services/haDashboardConfigurationRepository';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../services/haRegistryPresentation';
import type { PropertyFloorInput } from '../services/roomProperties';
import { getSafeStorage, safeGetItem, safeSetItem } from '../services/safeStorage';
import type { MockEntityStateMap } from '../types/ha';

/**
 * Builds Home out of the rooms Home Assistant already describes.
 *
 * Three entry points, one rule each:
 *
 * - An empty Home, meaning no section and no card bound to an entity, is built
 *   and saved without asking, once per page load. There is nothing to protect.
 * - A Home someone arranged, with nothing generated on it yet, gets an offer
 *   (the banner). Accepting adds the generated sections under what is there.
 * - In edit mode the toolbar can rebuild the generated sections. That goes
 *   through the editor's own history, so it can be undone, and it is saved
 *   when edit mode is left, like any other edit.
 *
 * The scope is the home selected on the Rooms page. With two homes on one
 * instance, one Home page for both would be two apartments pretending to be
 * one building.
 */

const BANNER_DISMISSED_STORAGE_KEY = 'casaui.home-generator.banner-dismissed.v1';

type Translate = ReturnType<typeof useI18n>['t'];

type UseDashboardGenerationOptions = {
  canEditDashboard: boolean;
  canManageRooms: boolean;
  isConnected: boolean;
  callApi?: DashboardHaApiCaller;
  areas: readonly HaArea[];
  entityRegistry: readonly HaEntityRegistryEntry[];
  deviceRegistry: readonly HaDeviceRegistryEntry[];
  states: MockEntityStateMap;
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

export type DashboardGenerationBanner = { rooms: number; cards: number };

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

function readBannerDismissed(): boolean {
  return safeGetItem(getSafeStorage(), BANNER_DISMISSED_STORAGE_KEY) === '1';
}

export function useDashboardGeneration({
  canEditDashboard,
  canManageRooms,
  isConnected,
  callApi,
  areas,
  entityRegistry,
  deviceRegistry,
  states,
  layout,
  persistenceReady,
  isEditMode,
  onApply,
  onPublish,
  onBeginEdit,
  onNotify,
}: UseDashboardGenerationOptions) {
  const { t } = useI18n();
  const [floors, setFloors] = React.useState<PropertyFloorInput[]>([]);
  const [floorsLoaded, setFloorsLoaded] = React.useState(false);
  const [isBusy, setIsBusy] = React.useState(false);
  const [bannerDismissed, setBannerDismissed] = React.useState(readBannerDismissed);
  const autoAttemptedRef = React.useRef(false);

  React.useEffect(() => {
    if (!isConnected || !callApi) {
      setFloors([]);
      setFloorsLoaded(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const payload = await callApi({ type: 'config/floor_registry/list' }, { reportError: false });
        if (!cancelled) setFloors(parseFloors(payload));
      } catch (error) {
        // Without floors every area belongs to one home, which is still the
        // right dashboard for an installation that only has one.
        console.warn('[CasaUI:generator] floor registry unavailable', error);
        if (!cancelled) setFloors([]);
      } finally {
        if (!cancelled) setFloorsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [callApi, isConnected]);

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

  const generatorInput = React.useMemo<DashboardGeneratorInput>(
    () => ({ areas, devices: deviceRegistry, entities: entityRegistry, states, allowedAreaIds }),
    [allowedAreaIds, areas, deviceRegistry, entityRegistry, states],
  );
  const inputRef = React.useRef(generatorInput);
  inputRef.current = generatorInput;
  const layoutRef = React.useRef(layout);
  layoutRef.current = layout;

  const hasStates = React.useMemo(() => Object.keys(states).length > 0, [states]);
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
  const generatedPresent = hasGeneratedSections(layout.sections);

  const composeAndPublish = React.useCallback(
    async (trigger: 'auto' | 'banner') => {
      const plan = generateDashboardPlan(inputRef.current);
      if (plan.cardCount === 0) {
        if (trigger === 'banner') onNotify('info', t('home.generator.nothing'));
        return;
      }
      const current = layoutRef.current;
      const next = applyGeneratedPlan(
        current,
        plan,
        isPlaceholderDashboard(current.sections, current.widgets) ? 'replace' : 'merge',
      );
      onApply(next);
      setIsBusy(true);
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
      } finally {
        setIsBusy(false);
      }
    },
    [onApply, onNotify, onPublish, t],
  );

  React.useEffect(() => {
    if (!ready || isEditMode || !placeholder || autoAttemptedRef.current) return;
    autoAttemptedRef.current = true;
    void composeAndPublish('auto');
  }, [composeAndPublish, isEditMode, placeholder, ready]);

  const offerBanner = ready && !isEditMode && !placeholder && !generatedPresent && !bannerDismissed;
  const bannerPlan = React.useMemo(
    () => (offerBanner ? generateDashboardPlan(generatorInput) : null),
    [generatorInput, offerBanner],
  );

  const build = React.useCallback(() => {
    if (isBusy) return;
    void composeAndPublish('banner');
  }, [composeAndPublish, isBusy]);

  const regenerate = React.useCallback(() => {
    const plan = generateDashboardPlan(inputRef.current);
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
  }, [onApply, onBeginEdit, onNotify, t]);

  const dismissBanner = React.useCallback(() => {
    safeSetItem(getSafeStorage(), BANNER_DISMISSED_STORAGE_KEY, '1');
    setBannerDismissed(true);
  }, []);

  const banner: DashboardGenerationBanner | null =
    bannerPlan && bannerPlan.cardCount > 0 ? { rooms: bannerPlan.rooms.length, cards: bannerPlan.cardCount } : null;

  return {
    banner,
    isBusy,
    // The home the generated dashboard is for, and its floors, for the
    // compact shell's header.
    selectedProperty,
    floors,
    canRegenerate: ready && isEditMode,
    build,
    regenerate,
    dismissBanner,
  };
}
