/**
 * Which entities a room or the Security page shows when Home Assistant reports
 * more entities than a person would call "things in this room".
 */

/** The integration behind the Home Assistant companion app on phones and tablets. */
const COMPANION_APP_PLATFORM = 'mobile_app';

const READING_DOMAINS = new Set(['sensor', 'binary_sensor']);

/**
 * The companion app reports the phone itself: its battery, its Wi-Fi, where it
 * is. Those sensors sit in whatever room the phone was assigned to, but they
 * are not readings of that room.
 */
export function isPhoneAppSensor(entityId: string, platform: string | null | undefined): boolean {
  if (platform !== COMPANION_APP_PLATFORM) return false;
  return READING_DOMAINS.has(entityId.split('.')[0] ?? '');
}

/**
 * One entity per physical device, for devices that register the same thing
 * several times: a Tapo camera has an HD stream, an SD stream and a direct
 * variant of each.
 *
 * Within a device a reachable entity wins, then the shorter id, which is the
 * base stream rather than a derived one, then the id itself, so the choice is
 * the same on every render. Entities without a device are kept as they are.
 * The result follows the order in which each device first appears.
 */
export function pickOneEntityPerDevice(
  entityIds: readonly string[],
  deviceIdOf: (entityId: string) => string | null | undefined,
  isReachable: (entityId: string) => boolean = () => true,
): string[] {
  const chosenByKey = new Map<string, string>();
  const keyOrder: string[] = [];
  for (const entityId of entityIds) {
    const deviceId = deviceIdOf(entityId);
    const key = deviceId ? `device:${deviceId}` : `entity:${entityId}`;
    const current = chosenByKey.get(key);
    if (current === undefined) {
      chosenByKey.set(key, entityId);
      keyOrder.push(key);
      continue;
    }
    if (isPreferred(entityId, current, isReachable)) chosenByKey.set(key, entityId);
  }
  return keyOrder.map((key) => chosenByKey.get(key) as string);
}

function isPreferred(candidate: string, current: string, isReachable: (entityId: string) => boolean): boolean {
  const candidateReachable = isReachable(candidate);
  if (candidateReachable !== isReachable(current)) return candidateReachable;
  if (candidate.length !== current.length) return candidate.length < current.length;
  return candidate < current;
}

/** Reachable entities first. Each group keeps the order it came in. */
export function sortReachableFirst(
  entityIds: readonly string[],
  isReachable: (entityId: string) => boolean,
): string[] {
  return [...entityIds.filter(isReachable), ...entityIds.filter((entityId) => !isReachable(entityId))];
}
