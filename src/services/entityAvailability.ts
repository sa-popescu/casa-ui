/**
 * Whether Home Assistant is currently unable to answer for an entity.
 *
 * `unavailable` always means the integration or the device cannot be reached.
 * `unknown` is ambiguous. For a light, a sensor or a camera it means the same
 * thing in practice: the device has told Home Assistant nothing. For a button,
 * a scene or an event entity it is the normal resting state, because those
 * entities only ever hold the moment they were last used, and treating it as an
 * outage would hide every button that has never been pressed.
 *
 * A state that has not reached the browser yet is not unavailable. That is
 * loading, and callers show it as such.
 */

const RESTING_UNKNOWN_DOMAINS: ReadonlySet<string> = new Set([
  'button',
  'input_button',
  'scene',
  'event',
  'notify',
  'conversation',
  'tts',
  'stt',
  'image',
]);

function domainOf(entityId: string): string {
  const separator = entityId.indexOf('.');
  return separator === -1 ? '' : entityId.slice(0, separator);
}

export function isEntityUnavailable(entityId: string, state: string | null | undefined): boolean {
  if (state === null || state === undefined) return false;
  const normalized = state.trim().toLowerCase();
  if (normalized === 'unavailable') return true;
  if (normalized === 'unknown') return !RESTING_UNKNOWN_DOMAINS.has(domainOf(entityId));
  return false;
}
