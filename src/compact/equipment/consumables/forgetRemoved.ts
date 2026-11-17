import { forgetConsumable } from '../../../services/consumablesProtocol';
import type { HaApiCaller } from '../../../services/haHistory';
import type { ReplacedDates } from './consumableModel';

/**
 * After a save that removed consumables, drops the dates the integration
 * kept for them (an administrator's command). Best effort: a date left
 * behind is read by nobody, since consumable ids are never reused.
 */
export async function forgetRemovedConsumables(
  callApi: HaApiCaller | undefined,
  dates: ReplacedDates,
  removedIds: ReadonlySet<string>,
  // Only these devices; every device when left out (a kind's consumable).
  deviceIds?: ReadonlySet<string>,
): Promise<void> {
  if (!callApi || removedIds.size === 0) return;
  const pairs = Object.entries(dates).flatMap(([deviceId, entries]) =>
    deviceIds && !deviceIds.has(deviceId) ? [] : Object.keys(entries).filter((id) => removedIds.has(id)).map((id) => [deviceId, id] as const),
  );
  await Promise.allSettled(pairs.map(([deviceId, consumableId]) => forgetConsumable(callApi, deviceId, consumableId)));
}
