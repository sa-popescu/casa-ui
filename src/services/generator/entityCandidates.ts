// Judging one entity for the generator: whether it may become a card, the
// title it gets, and which of two entities of one device wins.
import { isEntityUnavailable } from '../entityAvailability';
import {
  fallbackTitleFromEntityId,
  type HaDeviceRegistryEntry,
  type HaEntityRegistryEntry,
} from '../haRegistryPresentation';
import type { Candidate, DashboardGeneratorInput, GeneratorEntityState } from './generatorTypes';

export function domainOf(entityId: string): string {
  const separator = entityId.indexOf('.');
  return separator === -1 ? '' : entityId.slice(0, separator);
}

function readFriendlyName(state: GeneratorEntityState | undefined): string | undefined {
  const raw = state?.rawAttributes?.friendly_name;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/**
 * The name the registry already holds, never a name this module made up. The
 * entity id is the last resort and is only ever reformatted, not invented.
 */
export function resolveCardTitle(
  entity: HaEntityRegistryEntry,
  state: GeneratorEntityState | undefined,
): string {
  return (
    entity.name?.trim() ||
    readFriendlyName(state) ||
    entity.originalName?.trim() ||
    fallbackTitleFromEntityId(entity.entityId)
  );
}

type Eligibility = 'eligible' | 'excluded' | 'unavailable';

export function classifyEntity(
  entity: HaEntityRegistryEntry,
  device: HaDeviceRegistryEntry | undefined,
  states: DashboardGeneratorInput['states'],
): Eligibility {
  // Diagnostic and configuration entities describe the installation, not the
  // home. This is the same distinction the area-assignment assistant draws.
  if (entity.entityCategory) return 'excluded';
  if (entity.disabledBy || entity.hiddenBy) return 'excluded';
  if (domainOf(entity.entityId) === 'update') return 'excluded';
  if (device?.entryType === 'service') return 'excluded';
  if (device?.disabledBy) return 'excluded';
  // The registry keeps rows for entities that were never brought up. Without a
  // state there is nothing to show and nothing to command.
  const state = states[entity.entityId];
  if (state === undefined) return 'excluded';
  return isEntityUnavailable(entity.entityId, state.state) ? 'unavailable' : 'eligible';
}

/**
 * Among several entities of the same domain on the same device, the one a
 * person would pick. Shorter names win, because Home Assistant builds the
 * variants by appending: "cam1 SD Stream (Direct)" is the derived one and
 * "Tapo-Entrance HD Stream" is not shorter than "cam2 SD Stream" — so the
 * entity id length breaks the tie deterministically and the id itself settles
 * anything still equal. The point is not that this always picks the nicest
 * label; it is that it picks one, always the same one, without guessing.
 */
export function preferPrimaryEntity(left: Candidate, right: Candidate): Candidate {
  if (left.entity.entityId.length !== right.entity.entityId.length) {
    return left.entity.entityId.length < right.entity.entityId.length ? left : right;
  }
  return left.entity.entityId <= right.entity.entityId ? left : right;
}

/** The place of a value in a ranking; anything not listed comes after all of it. */
export function rankOf(list: readonly string[], value: string): number {
  const index = list.indexOf(value);
  return index === -1 ? list.length : index;
}
