import type { HaApiCaller } from './haHistory';

/**
 * When a sensor last reported (casaui/entity/last_reported, see
 * custom_components/casaui/entity_reports.py).
 *
 * Home Assistant keeps `last_reported` on every state: the last time the
 * device sent a value, the same value included. The state stream the page
 * follows leaves it out, so a battery sensor that wakes every two hours and
 * finds the room as it was looks silent from the states alone. The
 * integration answers it for up to 50 entities the user may read.
 */
export const LAST_REPORTED_TYPE = 'casaui/entity/last_reported';
export const LAST_REPORTED_MAX_ENTITIES = 50;

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

/** Exactly { type, entity_ids }: 1 to 50 distinct entity ids. */
export function isValidLastReportedMessage(message: Record<string, unknown>): boolean {
  const ids = message.entity_ids;
  return (
    message.type === LAST_REPORTED_TYPE &&
    Object.keys(message).every((key) => key === 'type' || key === 'entity_ids') &&
    Array.isArray(ids) &&
    ids.length >= 1 &&
    ids.length <= LAST_REPORTED_MAX_ENTITIES &&
    new Set(ids).size === ids.length &&
    ids.every((id) => typeof id === 'string' && id.length <= 255 && ENTITY_ID.test(id))
  );
}

/** Thrown when this Home Assistant runs a Casa UI without the command. */
export class LastReportedUnsupportedError extends Error {}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** Each entity's last report as epoch milliseconds; entities it may not read are left out. */
export async function fetchLastReported(callApi: HaApiCaller, entityIds: string[]): Promise<Map<string, number>> {
  let answer: unknown;
  try {
    answer = await callApi({ type: LAST_REPORTED_TYPE, entity_ids: entityIds }, { reportError: false, throwOnError: true });
  } catch (error) {
    const code = errorCode(error);
    if (code === 'unknown_command' || code === 'not_supported') throw new LastReportedUnsupportedError(code);
    throw error;
  }
  const reported = (answer as { last_reported?: unknown } | null)?.last_reported;
  const result = new Map<string, number>();
  if (reported && typeof reported === 'object') {
    for (const [entityId, value] of Object.entries(reported as Record<string, unknown>)) {
      const at = typeof value === 'string' ? Date.parse(value) : Number.NaN;
      if (Number.isFinite(at)) result.set(entityId, at);
    }
  }
  return result;
}
