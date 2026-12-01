// The developer tools' pure parts: the data an action is given, typed as JSON
// or as "key: value" lines, and the entities matching a search. No React here.

import type { HaEntityStateMap } from '../../../types/ha';

function valueOf(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed === '') return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    // Quotes around a plain text are optional, as in YAML.
    return trimmed.replace(/^(['"])(.*)\1$/, '$2');
  }
}

/**
 * An action's data: a JSON object, or "key: value" lines (a value may be a
 * number, true or false, a [list] or an {object} in JSON). Null for anything
 * else, with the line that could not be read.
 */
export function parseActionData(text: string): { data: Record<string, unknown> } | { error: number } {
  const trimmed = text.trim();
  if (!trimmed) return { data: {} };
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { data: parsed as Record<string, unknown> } : { error: 1 };
    } catch {
      return { error: 1 };
    }
  }
  const data: Record<string, unknown> = {};
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = /^\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(line);
    if (!match?.[1]) return { error: index + 1 };
    data[match[1]] = valueOf(match[2] ?? '');
  }
  return { data };
}

export type HaStateRow = { entityId: string; state: string; attributes: Record<string, unknown> };

/** The entities whose id, name or state hold every word typed. */
export function matchStates(states: HaEntityStateMap, query: string, limit: number): { rows: HaStateRow[]; total: number } {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const all = Object.entries(states)
    .map(([entityId, entity]) => ({ entityId, state: String(entity.state ?? ''), attributes: entity.rawAttributes ?? {} }))
    .filter((row) => {
      if (!words.length) return true;
      const name = typeof row.attributes.friendly_name === 'string' ? row.attributes.friendly_name : '';
      const haystack = `${row.entityId} ${name} ${row.state}`.toLocaleLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .sort((left, right) => left.entityId.localeCompare(right.entityId));
  return { rows: all.slice(0, limit), total: all.length };
}
