import { useMemo, useRef } from 'react';
import type { HomeAttentionItem } from '../../../components/homeAttention/homeAttentionEngine';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { discoverAppliances, type Appliance } from '../appliances/applianceModel';
import { useApplianceSettings } from '../appliances/useApplianceSettings';
import { useProfileText } from '../appliances/useProfileText';
import { applianceRoute } from '../equipmentRoute';
import { compileProfiles, effectiveProfiles, effectiveRules } from '../profiles/applianceSettings';
import { consumableState, replacedDatesOf, type ConsumableState, type ReplacedDates, type ResolvedConsumable } from './consumableModel';
import { useConsumableTexts } from './useConsumableTexts';

/**
 * The consumables that are due now, in the whole house, for the Activity
 * inbox. Anyone may say one was replaced, so everyone signed in is told.
 *
 * Which appliances have which consumables is worked out again only when the
 * household's settings or Home Assistant's registries change, not on every
 * state: that takes the whole profile engine, and the wall tablet is slow.
 * Where each one stands is read on every state, which is cheap.
 */

export const CONSUMABLE_ATTENTION_PREFIX = 'maintenance:consumable';

export type DueConsumable = { appliance: Appliance; resolved: ResolvedConsumable; state: Exclude<ConsumableState, { level: 'ok' | 'soon' | 'unknown' }> };
type Due = DueConsumable;

type Options = {
  connected: boolean;
  callApi: DashboardHaApiCaller | undefined;
  userId: string;
  entityRegistry: readonly HaEntityRegistryEntry[];
  deviceRegistry: readonly HaDeviceRegistryEntry[];
};

/** One due consumable, with the date it was due: once replaced, the next time is a new one. */
export const dueKey = (due: Due) => `${due.appliance.id}:${due.resolved.consumable.id}:${due.state.measure === 'time' ? due.state.dueAt : 'sensor'}`;
const sameDue = (left: readonly Due[], right: readonly Due[]) => left.length === right.length && left.every((due, index) => dueKey(due) === dueKey(right[index]!));

/** The consumables of these appliances that are due now, in their order. */
export function findDueConsumables(appliances: readonly Appliance[], dates: ReplacedDates, states: HaEntityStateMap, now: number): DueConsumable[] {
  return appliances.flatMap((appliance) =>
    appliance.consumables.flatMap((resolved): DueConsumable[] => {
      const state = consumableState(resolved, appliance.id, dates, states, now);
      return state.level === 'due' ? [{ appliance, resolved, state } as DueConsumable] : [];
    }),
  );
}

export function useDueConsumableAttention({ connected, callApi, userId, entityRegistry, deviceRegistry }: Options): HomeAttentionItem[] {
  const { t } = useI18n();
  const text = useProfileText();
  const words = useConsumableTexts();
  // Read only: what a consumable is, never changed from here.
  const { settings, loaded } = useApplianceSettings({ connected, callApi, canConfigure: false, userId });
  const watching = connected && loaded;
  const profiles = useMemo(() => compileProfiles(effectiveProfiles(settings.profiles)), [settings.profiles]);
  const rules = useMemo(() => effectiveRules(settings.rules), [settings.rules]);
  const discovery = useMemo(() => ({ profiles, rules, devices: settings.devices, entityRegistry, deviceRegistry }), [deviceRegistry, entityRegistry, profiles, rules, settings.devices]);
  const discovered = useRef<{ for: typeof discovery; appliances: Appliance[] } | null>(null);

  const select = useMemo(
    () => (states: HaEntityStateMap): Due[] => {
      if (!watching) return [];
      if (discovered.current?.for !== discovery) {
        const appliances = discoverAppliances({
          entities: entityRegistry,
          devices: deviceRegistry,
          states,
          profiles,
          rules,
          deviceEdits: settings.devices,
        }).filter((appliance) => appliance.consumables.length > 0);
        discovered.current = { for: discovery, appliances };
      }
      return findDueConsumables(discovered.current.appliances, replacedDatesOf(entityRegistry, states), states, Date.now());
    },
    [deviceRegistry, discovery, entityRegistry, profiles, rules, settings.devices, watching],
  );
  const due = useEntityStates(select, sameDue);

  return useMemo(() => {
    const now = Date.now();
    return due.map(({ appliance, resolved, state }): HomeAttentionItem => {
      const name = text(resolved.consumable.label);
      const every = resolved.consumable.every;
      const description =
        state.measure === 'time' && every
          ? [t('equipment.consumables.notice.time', { date: words.day(state.dueAt, now), every: words.every(every) }), words.replaced(state.replaced, now)].join(' ')
          : t('equipment.consumables.notice.sensor');
      return {
        // With the date it was due: once it is replaced, the next time is news again.
        id: `${CONSUMABLE_ATTENTION_PREFIX}:${dueKey({ appliance, resolved, state })}`,
        severity: 'warning',
        category: 'maintenance',
        title: t('equipment.consumables.notice.title', { device: appliance.name, name }),
        description,
        deviceName: appliance.name,
        route: applianceRoute(appliance.id),
      };
    });
  }, [due, t, text, words]);
}
