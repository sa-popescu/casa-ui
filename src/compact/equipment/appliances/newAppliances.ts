import { useEffect, useMemo } from 'react';
import type { HomeAttentionItem } from '../../../components/homeAttention/homeAttentionEngine';
import { useEntityStates } from '../../../hooks/useHaEntities';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { applianceRoute } from '../equipmentRoute';
import { compileProfiles, effectiveProfiles, effectiveRules, type ApplianceSettings } from '../profiles/applianceSettings';
import { discoverAppliances } from './applianceModel';
import { useApplianceSettings } from './useApplianceSettings';
import { useProfileText } from './useProfileText';

/**
 * A new appliance is announced in the Activity inbox, to administrators: a
 * device that became an appliance and is not among the devices the household
 * has already seen (`known` in the shared appliance settings). Opening the
 * appliance, hiding it or ignoring the notice settles it.
 *
 * The first administrator session after this feature arrives writes every
 * device there is as known, so nothing already in the house is announced.
 */

export const NEW_APPLIANCE_ATTENTION_PREFIX = 'configuration:new-appliance';

type House = { entities: readonly HaEntityRegistryEntry[]; devices: readonly HaDeviceRegistryEntry[]; states: HaEntityStateMap };

export type NewAppliance = { id: string; name: string; profileId: string };

/** The appliances the household has not seen yet; none until `known` exists. */
export function findNewAppliances(house: House, settings: ApplianceSettings): NewAppliance[] {
  if (!settings.known) return [];
  const settled = new Set([...settings.known, ...settings.hidden]);
  // Only the devices not seen before are looked at, so this costs nothing on a house without news.
  const devices = house.devices.filter((device) => !settled.has(device.id));
  if (devices.length === 0) return [];
  return discoverAppliances({
    entities: house.entities,
    devices,
    states: house.states,
    profiles: compileProfiles(effectiveProfiles(settings.profiles)),
    rules: effectiveRules(settings.rules),
    deviceEdits: settings.devices,
  }).map((appliance) => ({ id: appliance.id, name: appliance.name, profileId: appliance.profile.id }));
}

const sameList = (left: readonly NewAppliance[], right: readonly NewAppliance[]) =>
  left.length === right.length && left.every((item, index) => item.id === right[index]!.id && item.name === right[index]!.name && item.profileId === right[index]!.profileId);

/** `known` with these devices added, the oldest dropped past the cap the settings keep. */
export function withKnown(settings: ApplianceSettings, deviceIds: readonly string[]): ApplianceSettings {
  return { ...settings, known: [...new Set([...(settings.known ?? []), ...deviceIds])] };
}

type Options = {
  connected: boolean;
  callApi: DashboardHaApiCaller | undefined;
  // An administrator who may change the household's configuration: only they are told, and only they write `known`.
  canWrite: boolean;
  userId: string;
  entityRegistry: readonly HaEntityRegistryEntry[];
  deviceRegistry: readonly HaDeviceRegistryEntry[];
};

export function useNewApplianceAttention({ connected, callApi, canWrite, userId, entityRegistry, deviceRegistry }: Options): HomeAttentionItem[] {
  const { t } = useI18n();
  const text = useProfileText();
  const store = useApplianceSettings({ connected: connected && canWrite, callApi: canWrite ? callApi : undefined, canConfigure: canWrite, userId });
  const { settings, loaded, readOnly, save } = store;
  const watching = connected && canWrite && loaded && !readOnly;

  // The first time: every device there is now is known, so only later ones are news.
  const needsBaseline = watching && settings.known === undefined && deviceRegistry.length > 0;
  useEffect(() => {
    if (!needsBaseline) return;
    void save((current) => (current.known ? current : withKnown(current, deviceRegistry.map((device) => device.id))));
  }, [deviceRegistry, needsBaseline, save]);

  const select = useMemo(
    () => (states: HaEntityStateMap) => (watching ? findNewAppliances({ entities: entityRegistry, devices: deviceRegistry, states }, settings) : []),
    [deviceRegistry, entityRegistry, settings, watching],
  );
  const fresh = useEntityStates(select, sameList);

  return useMemo(() => {
    const profiles = effectiveProfiles(settings.profiles);
    return fresh.map((appliance): HomeAttentionItem => {
      const profile = profiles.find((entry) => entry.id === appliance.profileId);
      return {
        id: `${NEW_APPLIANCE_ATTENTION_PREFIX}:${appliance.id}`,
        severity: 'info',
        category: 'configuration',
        title: t('equipment.newAppliance.title', { name: appliance.name }),
        description: t('equipment.newAppliance.description', { kind: profile ? text(profile.name) : appliance.profileId }),
        deviceName: appliance.name,
        route: applianceRoute(appliance.id),
      };
    });
  }, [fresh, settings.profiles, t, text]);
}
