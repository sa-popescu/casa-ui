// The Rooms page's side of light lockouts: which binding holds each light of
// a room, what the light's tile adds to its status while it is held, and the
// entities a lockout picker offers.
import type { GlassDropdownOption } from '../../components/ui/GlassDropdown';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import {
  formatLockoutRemaining,
  isLockoutHoldActive,
  resolveLightLockoutBinding,
  resolveLockoutRemainingMs,
  suggestLockoutCandidates,
  type LightLockoutConfig,
  type LockoutBinding,
} from '../../services/lightLockouts';
import type { HaEntityStateMap } from '../../types/ha';
import { getEntityFriendlyName } from './entityLabelModel';

/** How many candidates a lockout picker lists, best name overlap first. */
const LOCKOUT_PICKER_LIMIT = 40;

export type RoomLightLockout = { binding: LockoutBinding; scope: 'light' | 'room'; isHeld: boolean };

export function resolveRoomLightLockouts(
  lightEntityIds: string[],
  config: LightLockoutConfig,
  areaId: string | null,
  haStates: HaEntityStateMap,
): Record<string, RoomLightLockout> {
  const result: Record<string, RoomLightLockout> = {};
  lightEntityIds.forEach((entityId) => {
    const resolved = resolveLightLockoutBinding(config, entityId, areaId);
    if (!resolved) return;
    result[entityId] = {
      binding: resolved.binding,
      scope: resolved.scope,
      isHeld: isLockoutHoldActive(haStates[resolved.binding.holdEntityId]),
    };
  });
  return result;
}

// A second hand is only worth running while a hold actually has a timer
// reporting a remaining time; otherwise the badge is static text.
export function hasRunningLockoutTimer(lockouts: Record<string, RoomLightLockout>, haStates: HaEntityStateMap) {
  return Object.values(lockouts).some(
    (entry) =>
      entry.isHeld &&
      Boolean(entry.binding.timerEntityId) &&
      resolveLockoutRemainingMs(haStates[entry.binding.timerEntityId ?? '']) !== null,
  );
}

/**
 * What a light an automation is deliberately holding off adds to its tile's
 * status, or null.
 *
 * Without it the tile shows an ordinary "off" and switching it on appears to
 * do nothing, because the automation turns the light straight back off. The
 * remaining time is shown only when a timer entity actually reported one.
 */
export function describeLightLockout(
  entry: RoomLightLockout | undefined,
  haStates: HaEntityStateMap,
  clockMs: number,
  rt: RoomsTranslator,
) {
  if (!entry || !entry.isHeld) {
    return null;
  }
  const remainingMs = entry.binding.timerEntityId
    ? resolveLockoutRemainingMs(haStates[entry.binding.timerEntityId], clockMs)
    : null;
  return remainingMs === null
    ? rt('lockoutHeld')
    : rt('lockoutRemaining', { time: formatLockoutRemaining(remainingMs) });
}

export function selectEntityIdsInDomains(haStates: HaEntityStateMap, domains: readonly string[]) {
  return Object.keys(haStates).filter((entityId) => domains.includes(entityId.split('.')[0]!));
}

// The options of one picker: "none", then the candidates whose names are
// closest to the light's, with the current choice kept even when it is not.
export function buildLockoutPickerOptions(
  referenceEntityId: string,
  candidateIds: string[],
  selectedId: string | undefined,
  haStates: HaEntityStateMap,
  rt: RoomsTranslator,
): GlassDropdownOption[] {
  const ordered = suggestLockoutCandidates(referenceEntityId, candidateIds);
  const shortlist = ordered.slice(0, LOCKOUT_PICKER_LIMIT);
  if (selectedId && !shortlist.includes(selectedId)) shortlist.unshift(selectedId);
  return [
    { id: '', name: rt('lockoutNone') },
    ...shortlist.map((entityId) => ({
      id: entityId,
      name: `${getEntityFriendlyName(entityId, haStates[entityId])} · ${entityId}`,
    })),
  ];
}
