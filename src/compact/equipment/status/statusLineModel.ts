import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { isOff } from '../appliances/controls/entityValues';
import { slotEntity, type Appliance } from '../appliances/applianceModel';
import type { ProfileText, StatusPart, StatusLine, StatusSource, StatusStep, StatusValue } from '../profiles/profileTypes';

/**
 * Puts an appliance in one line from a status line's parts (data, never
 * code): each part reads one entity of the appliance, its state or one of
 * its attributes, and says it in words. Substitution only: the household's
 * words are text with "{}" where the value goes, Casa UI's are catalogue
 * keys, and what comes out is plain text drawn by React.
 *
 * A part is left out when it has nothing to say: its slot holds no entity,
 * its value is missing, empty, "unknown" or "unavailable" (unless it has
 * words for off), or it waits for something that is off.
 */

export type StatusTools = {
  t: (key: TranslationKey, values?: Record<string, string | number>) => string;
  // An option name as the household reads it ("medium_low" → "Medium low").
  label: (value: string) => string;
  format: (value: number, unit?: string, step?: number) => string;
  formatTime: (ms: number) => string;
  // The household's own words in the language on screen (useProfileText).
  text: (text: ProfileText) => string;
};

export type StatusParts = { parts: string[]; value: string | null };

const MISSING = new Set(['', 'unknown', 'unavailable']);

/** The entity a part reads: the first of its slot, or one of the device's own. */
export function sourceEntityId(appliance: Appliance, from: StatusSource): string | undefined {
  if ('slot' in from) return slotEntity(appliance, from.slot)?.entityId;
  return appliance.entities.some((entity) => entity.entityId === from.entity) ? from.entity : undefined;
}

/** The state, or the first of the attributes that has a value. */
export function readValue(state: HaEntityState | undefined, attributes: readonly string[] | undefined): unknown {
  if (!attributes || attributes.length === 0) return state?.state;
  for (const name of attributes) {
    const value = state?.rawAttributes?.[name];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && !value.trim()) continue;
    return value;
  }
  return undefined;
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return MISSING.has(value.trim()) ? undefined : value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  return undefined;
}

function asNumber(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? number : undefined;
}

// Off, unknown, unavailable, empty or missing count as off.
function isOn(value: unknown) {
  if (typeof value === 'boolean') return value;
  if (value === undefined || value === null) return false;
  const text = String(value).trim();
  return text !== '' && !isOff(text);
}

// As useFormatValue does: "25°" and "55%" sit on the number, other units after a space.
function withUnit(text: string, unit: string | undefined) {
  if (!unit) return text;
  return unit === '°' || unit === '%' ? `${text}${unit}` : `${text} ${unit}`;
}

function formatNumber(number: number, unit: string | undefined, step: StatusStep | undefined, tools: StatusTools) {
  if (step === undefined) return withUnit(String(number), unit);
  return tools.format(number, unit, step === 'auto' ? (number < 10 ? 0.1 : 1) : step);
}

/** Words with the value in them; the value alone when there are none. */
function fill(words: ProfileText | undefined, value: string, count: number | undefined, tools: StatusTools) {
  if (!words) return value;
  if ('key' in words) return tools.t(words.key, { value, time: value, ...(count !== undefined ? { count } : {}) });
  const text = tools.text(words).trim();
  if (!text) return value;
  if (!text.includes('{}')) return value ? `${text} ${value}` : text;
  return text.replace('{}', () => value).trim();
}

function shows(part: StatusPart, appliance: Appliance, states: HaEntityStateMap, entityId: string) {
  if (!part.when) return true;
  const watched = part.when === 'on' ? entityId : slotEntity(appliance, part.when.slot)?.entityId;
  return watched !== undefined && isOn(states[watched]?.state);
}

/** What one part says, or null when it has nothing to say. */
export function statusPartText(part: StatusPart, appliance: Appliance, states: HaEntityStateMap, tools: StatusTools): string | null {
  const entityId = sourceEntityId(appliance, part.from);
  if (!entityId || !shows(part, appliance, states, entityId)) return null;
  const value = readValue(states[entityId], part.attributes);
  switch (part.show) {
    case 'onOff': {
      const on = isOn(value);
      const words = on ? part.words : part.offWords;
      return words ? fill(words, '', undefined, tools) || null : tools.t(on ? 'equipment.state.on' : 'equipment.state.off');
    }
    case 'text':
    case 'raw': {
      if (part.offWords && !isOn(value)) return fill(part.offWords, '', undefined, tools) || null;
      const text = asText(value);
      if (text === undefined) return null;
      return fill(part.words, part.show === 'text' ? tools.label(text) : text, undefined, tools);
    }
    case 'number': {
      const number = asNumber(value);
      if (number === undefined) return null;
      return fill(part.words, formatNumber(number, part.unit, part.step, tools), number, tools);
    }
    case 'time': {
      // Home Assistant gives times as ISO text.
      const ms = typeof value === 'string' ? Date.parse(value) : Number.NaN;
      if (!Number.isFinite(ms)) return null;
      return fill(part.words, tools.formatTime(ms), undefined, tools);
    }
  }
}

/** The number shown large, or null. */
export function statusValueText(spec: StatusValue | undefined, appliance: Appliance, states: HaEntityStateMap, tools: StatusTools): string | null {
  if (!spec) return null;
  const entityId = sourceEntityId(appliance, spec.from);
  const number = entityId ? asNumber(readValue(states[entityId], spec.attributes)) : undefined;
  return number === undefined ? null : formatNumber(number, spec.unit, spec.step, tools);
}

/** The parts the line says now, in order, and its number. */
export function statusLineParts(line: StatusLine, appliance: Appliance, states: HaEntityStateMap, tools: StatusTools): StatusParts {
  const parts = line.parts.flatMap((part) => {
    const text = statusPartText(part, appliance, states, tools);
    return text ? [text] : [];
  });
  return { parts, value: statusValueText(line.value, appliance, states, tools) };
}
