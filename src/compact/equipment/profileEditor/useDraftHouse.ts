import { useMemo } from 'react';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import { candidateDevices, discoverAppliances } from '../appliances/applianceModel';
import { compileProfiles, effectiveProfiles, effectiveRules, pinnedProfiles, type ApplianceSettings } from '../profiles/applianceSettings';
import { compileProfile } from '../profiles/compileProfile';
import type { ApplianceProfile } from '../profiles/profileTypes';
import { houseOptions, profileMoves, profilesWithDraft } from './editorModel';

/**
 * The house as it is with the saved profiles and as it would be with the
 * draft in place: which devices the draft recognises, which profile each
 * device ends up with, which devices a save would move to another profile,
 * one device drawn with the draft for the preview, and the devices of the
 * draft's kind (that one first).
 */

export type HouseInput = {
  entities: readonly HaEntityRegistryEntry[];
  devices: readonly HaDeviceRegistryEntry[];
  states: HaEntityStateMap;
};

export function useDraftHouse(house: HouseInput, settings: ApplianceSettings, draft: ApplianceProfile | null, previewChoice: string) {
  const { entities, devices, states } = house;
  const rules = useMemo(() => effectiveRules(settings.rules), [settings.rules]);
  const deviceProfiles = useMemo(() => pinnedProfiles(settings.devices), [settings.devices]);
  const saved = useMemo(() => compileProfiles(effectiveProfiles(settings.profiles)), [settings.profiles]);
  // The draft itself is always among them, even while a part of it would not pass the checks.
  const drafted = useMemo(() => {
    if (!draft) return { all: saved, own: null };
    const own = compileProfile(draft);
    const others = compileProfiles(effectiveProfiles(profilesWithDraft(settings.profiles, draft))).filter((profile) => profile.id !== draft.id);
    return { all: [...others, own], own };
  }, [draft, saved, settings.profiles]);

  return useMemo(() => {
    const candidates = candidateDevices({ entities, devices, states, rules });
    const profileOf = (profiles: typeof saved, forced: Record<string, string>) =>
      discoverAppliances({ entities, devices, states, rules, profiles, deviceProfiles: forced });
    const before = new Map(profileOf(saved, deviceProfiles).map((appliance) => [appliance.id, appliance.profile.id] as const));
    const afterAppliances = profileOf(drafted.all, deviceProfiles);
    const after = new Map(afterAppliances.map((appliance) => [appliance.id, appliance.profile.id] as const));
    const own = drafted.own;
    const previewId =
      (candidates.some((device) => device.id === previewChoice) ? previewChoice : undefined) ??
      afterAppliances.find((appliance) => appliance.profile.id === own?.id)?.id ??
      candidates.find((device) => own?.score?.(device.facts) != null)?.id ??
      candidates[0]?.id ??
      '';
    const preview =
      own && previewId
        ? profileOf(drafted.all, { ...deviceProfiles, [previewId]: own.id }).find((appliance) => appliance.id === previewId && appliance.profile.id === own.id) ?? null
        : null;
    // The devices the draft would be, the preview first; the preview alone when it would be none.
    const members = afterAppliances.filter((appliance) => appliance.profile.id === own?.id && appliance.id !== preview?.id);
    return {
      candidates,
      options: houseOptions(candidates),
      compiledDraft: own,
      winners: after,
      moves: profileMoves(candidates, before, after),
      previewId,
      preview,
      members: preview ? [preview, ...members] : members,
    };
  }, [deviceProfiles, devices, drafted, entities, previewChoice, rules, saved, states]);
}
