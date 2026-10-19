/**
 * An automation as Home Assistant keeps it (config/automation/config/<id>),
 * for editing one that Casa UI's builder did not make: its name, description
 * and mode as fields, and what starts it, what it checks and what it does as
 * JSON. Home Assistant writes the keys either way (`triggers` since 2024.10,
 * `trigger` before); the ones the automation has are kept as they are.
 */

export type HaAutomationConfig = Record<string, unknown>;

export const AUTOMATION_MODES = ['single', 'restart', 'queued', 'parallel'] as const;
export type AutomationMode = (typeof AUTOMATION_MODES)[number];

// What the JSON editor holds, in the automation's own key names.
const BODY_KEYS = [
  ['triggers', 'trigger'],
  ['conditions', 'condition'],
  ['actions', 'action'],
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseAutomationConfig(value: unknown): HaAutomationConfig | null {
  return isRecord(value) ? value : null;
}

export function automationMode(config: HaAutomationConfig): AutomationMode {
  const mode = config.mode;
  return (AUTOMATION_MODES as readonly unknown[]).includes(mode) ? (mode as AutomationMode) : 'single';
}

function bodyKey(config: HaAutomationConfig, pair: readonly [string, string]): string {
  return pair[1] in config && !(pair[0] in config) ? pair[1] : pair[0];
}

/** What starts it, what it checks and what it does, as editable JSON. */
export function automationBodyText(config: HaAutomationConfig): string {
  const body: Record<string, unknown> = {};
  for (const pair of BODY_KEYS) {
    const key = bodyKey(config, pair);
    body[key] = config[key] ?? [];
  }
  return JSON.stringify(body, null, 2);
}

export type AutomationEdit = { alias: string; description: string; mode: AutomationMode; body: string };

export type AutomationEditResult = { config: HaAutomationConfig } | { error: 'json' | 'shape' | 'alias' };

/**
 * The automation with the edits in, or why it cannot be saved. The JSON must
 * be an object holding only the three lists (under either name); everything
 * else the automation had (its id, variables, trace settings) is kept.
 */
export function applyAutomationEdit(original: HaAutomationConfig, edit: AutomationEdit): AutomationEditResult {
  const alias = edit.alias.trim();
  if (!alias) return { error: 'alias' };
  let body: unknown;
  try {
    body = JSON.parse(edit.body);
  } catch {
    return { error: 'json' };
  }
  if (!isRecord(body)) return { error: 'shape' };
  const allowed = new Set<string>(BODY_KEYS.flat());
  if (Object.keys(body).some((key) => !allowed.has(key))) return { error: 'shape' };
  const config: HaAutomationConfig = { ...original, alias, mode: edit.mode };
  const description = edit.description.trim();
  if (description) config.description = description;
  else delete config.description;
  for (const pair of BODY_KEYS) {
    // The list goes under the name the JSON gave it, and only once.
    const given = pair.find((key) => key in body);
    if (!given) continue;
    const value = (body as Record<string, unknown>)[given];
    if (!Array.isArray(value) && !isRecord(value)) return { error: 'shape' };
    delete config[pair[0]];
    delete config[pair[1]];
    config[given] = value;
  }
  return { config };
}

function asList(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.filter(isRecord);
  return isRecord(value) ? [value] : [];
}

function entityText(value: unknown): string | null {
  if (typeof value === 'string' && value) return value;
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join(', ') || null;
  return null;
}

// An action that calls nothing is named after what it is: a delay, a choice.
const STEP_KINDS = ['delay', 'wait_template', 'wait_for_trigger', 'choose', 'if', 'repeat', 'parallel', 'sequence', 'scene', 'event', 'stop', 'variables'];

// One line per item, plain enough to recognise it: the kind, then what it is about.
function describe(item: Record<string, unknown>, kindKeys: readonly string[]): string {
  const kind =
    (kindKeys.map((key) => item[key]).find((value) => typeof value === 'string' && value) as string | undefined) ??
    STEP_KINDS.find((key) => key in item);
  const target = isRecord(item.target) ? item.target : null;
  const about = entityText(item.entity_id) ?? entityText(target?.entity_id) ?? entityText(item.device_id) ?? null;
  const extra = typeof item.to === 'string' ? `→ ${item.to}` : typeof item.at === 'string' ? item.at : null;
  return [kind ?? '?', about, extra].filter(Boolean).join(' · ');
}

export type AutomationSummary = { triggers: string[]; conditions: string[]; actions: string[] };

/** What the automation does, one short line per item, for the editor's overview. */
export function summarizeAutomation(config: HaAutomationConfig): AutomationSummary {
  return {
    triggers: asList(config.triggers ?? config.trigger).map((item) => describe(item, ['trigger', 'platform'])),
    conditions: asList(config.conditions ?? config.condition).map((item) => describe(item, ['condition'])),
    actions: asList(config.actions ?? config.action).map((item) => describe(item, ['action', 'service'])),
  };
}
