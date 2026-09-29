import type { AutomationRecord } from './automationRecordsStore';

export type HaAutomation = {
  entityId: string;
  name: string;
  configId: string | null;
  state: string;
  lastTriggered: number | null;
};

// One automation in the list: from Home Assistant, from the builder, or both
// when the builder wrote it (then it is shown once, and can be edited).
export type AutomationEntry = {
  key: string;
  name: string;
  record: AutomationRecord | null;
  ha: HaAutomation | null;
};

function normalizeAlias(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

/**
 * Pairs each builder record with the Home Assistant automation it created: by
 * the config id the builder chose, then by the entity it was last linked to,
 * then, for records from before config ids, by the alias it wrote.
 */
export function joinAutomationEntries(
  records: readonly AutomationRecord[],
  haAutomations: readonly HaAutomation[],
): AutomationEntry[] {
  const claimed = new Map<string, AutomationRecord>();
  const matchOf = new Map<string, HaAutomation>();
  const claim = (record: AutomationRecord, ha: HaAutomation | undefined) => {
    if (!ha || claimed.has(ha.entityId) || matchOf.has(record.id)) return;
    claimed.set(ha.entityId, record);
    matchOf.set(record.id, ha);
  };

  const byConfigId = new Map(
    haAutomations.filter((entry) => entry.configId).map((entry) => [entry.configId as string, entry]),
  );
  records.forEach((record) => {
    if (typeof record.haConfigId === 'string' && record.haConfigId) claim(record, byConfigId.get(record.haConfigId));
  });

  const byEntityId = new Map(haAutomations.map((entry) => [entry.entityId, entry]));
  records.forEach((record) => {
    if (typeof record.linkedHaEntityId === 'string') claim(record, byEntityId.get(record.linkedHaEntityId));
  });

  // Only an alias that names exactly one unclaimed automation is a match.
  const byAlias = new Map<string, HaAutomation[]>();
  haAutomations.forEach((entry) => {
    if (claimed.has(entry.entityId)) return;
    const alias = normalizeAlias(entry.name);
    if (alias) byAlias.set(alias, [...(byAlias.get(alias) ?? []), entry]);
  });
  records.forEach((record) => {
    // A config id is the builder's own claim; its alias never overrides it.
    if (matchOf.has(record.id) || record.haConfigId) return;
    const candidates = byAlias.get(normalizeAlias(record.name)) ?? [];
    if (candidates.length === 1) claim(record, candidates[0]);
  });

  const entries: AutomationEntry[] = haAutomations.map((ha) => {
    const record = claimed.get(ha.entityId) ?? null;
    return { key: ha.entityId, name: ha.name, record, ha };
  });
  records.forEach((record) => {
    if (matchOf.has(record.id)) return;
    entries.push({
      key: `record:${record.id}`,
      name: typeof record.name === 'string' && record.name ? record.name : record.id,
      record,
      ha: null,
    });
  });
  return entries;
}
