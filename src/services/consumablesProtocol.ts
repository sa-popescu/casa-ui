import type { HaApiCaller } from './haHistory';
import { isRecord } from '../utils/values';

/**
 * When an appliance's consumable was replaced (custom_components/casaui/
 * consumables.py). The dates are read from the integration's sensor; these
 * are the two commands that change them:
 *
 * - `casaui/consumables/replaced` `{ device_id, consumable_id, at?, undo? }`
 *   (anyone signed in who may control the house): replaced now, at `at`, or
 *   back to the date before the last change (`undo`);
 * - `casaui/consumables/forget` `{ device_id, consumable_id }` (an
 *   administrator): drops what is kept for a consumable that no longer exists.
 *
 * The panel bridge passes them only in exactly these shapes
 * (panelBridgeAllowList.ts and the parent script in
 * docs/home-assistant-panel-bridge.md), and the integration checks it all again.
 */

export const CONSUMABLE_REPLACED_TYPE = 'casaui/consumables/replaced';
export const CONSUMABLE_FORGET_TYPE = 'casaui/consumables/forget';
export const CONSUMABLE_MESSAGE_TYPES = [CONSUMABLE_REPLACED_TYPE, CONSUMABLE_FORGET_TYPE] as const;

// Home Assistant's device ids, as the appliance settings take them.
const DEVICE_ID = /^[a-zA-Z0-9_-]{1,64}$/;
export const CONSUMABLE_ID = /^[a-z0-9_]{1,24}$/;
const MAX_TIME = 40;

const onlyKeys = (message: Record<string, unknown>, keys: readonly string[]) => Object.keys(message).every((key) => keys.includes(key));

export function isConsumableMessageType(type: string): boolean {
  return (CONSUMABLE_MESSAGE_TYPES as readonly string[]).includes(type);
}

/** Exactly one of the two shapes above, each id within its pattern, a time Date.parse reads. */
export function isValidConsumableMessage(message: Record<string, unknown>): boolean {
  if (typeof message.device_id !== 'string' || !DEVICE_ID.test(message.device_id)) return false;
  if (typeof message.consumable_id !== 'string' || !CONSUMABLE_ID.test(message.consumable_id)) return false;
  if (message.type === CONSUMABLE_FORGET_TYPE) return onlyKeys(message, ['type', 'device_id', 'consumable_id']);
  if (message.type !== CONSUMABLE_REPLACED_TYPE) return false;
  if (!onlyKeys(message, ['type', 'device_id', 'consumable_id', 'at', 'undo'])) return false;
  if (message.at !== undefined && (typeof message.at !== 'string' || message.at.length > MAX_TIME || !Number.isFinite(Date.parse(message.at)))) return false;
  return message.undo === undefined || typeof message.undo === 'boolean';
}

export type ReplacedEntry = { at: number; by: string };

/** What the integration answered for one consumable: when and by whom, or null when nothing is left. */
function readEntry(value: unknown): ReplacedEntry | null {
  if (!isRecord(value) || typeof value.at !== 'string') return null;
  const at = Date.parse(value.at);
  return Number.isFinite(at) ? { at, by: typeof value.by === 'string' ? value.by : '' } : null;
}

/**
 * Says a consumable was replaced (now, or `at`), or puts back the date before
 * the last change (`undo`). Answers what is kept now; throws when Home
 * Assistant refused it.
 */
export async function markConsumableReplaced(
  callApi: HaApiCaller,
  deviceId: string,
  consumableId: string,
  options: { at?: Date; undo?: boolean } = {},
): Promise<ReplacedEntry | null> {
  const message: Record<string, unknown> = { type: CONSUMABLE_REPLACED_TYPE, device_id: deviceId, consumable_id: consumableId };
  if (options.at) message.at = options.at.toISOString();
  if (options.undo) message.undo = true;
  const answer = await callApi(message, { reportError: false, throwOnError: true });
  return readEntry(isRecord(answer) ? answer.replaced : null);
}

/** Drops what is kept for a consumable that no longer exists (administrators). */
export async function forgetConsumable(callApi: HaApiCaller, deviceId: string, consumableId: string): Promise<boolean> {
  const answer = await callApi({ type: CONSUMABLE_FORGET_TYPE, device_id: deviceId, consumable_id: consumableId }, { reportError: false, throwOnError: true });
  return isRecord(answer) && answer.forgotten === true;
}
