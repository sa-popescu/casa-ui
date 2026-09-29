import { describe, expect, it } from 'vitest';
import { joinAutomationEntries, type HaAutomation } from './automationEntries';
import type { AutomationRecord } from './automationRecordsStore';

function ha(entityId: string, name: string, configId: string | null = null): HaAutomation {
  return { entityId, name, configId, state: 'on', lastTriggered: null };
}

function record(id: string, extra: Partial<AutomationRecord> = {}): AutomationRecord {
  return { id, name: id, updatedAt: 1, haConfigId: null, ...extra };
}

describe('joinAutomationEntries', () => {
  it('shows an automation the builder wrote once, paired by its config id', () => {
    const entries = joinAutomationEntries(
      [record('r1', { name: 'Hall light', haConfigId: 'hall_light_x1' })],
      [ha('automation.hall_light', 'Hall light', 'hall_light_x1'), ha('automation.other', 'Other', 'other')],
    );
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ key: 'automation.hall_light', record: { id: 'r1' } });
    expect(entries[1]).toMatchObject({ key: 'automation.other', record: null });
  });

  it('falls back to the linked entity, then to the alias for records without a config id', () => {
    const entries = joinAutomationEntries(
      [
        record('linked', { linkedHaEntityId: 'automation.a' }),
        record('legacy', { name: 'Evening lights' }),
      ],
      [ha('automation.a', 'A'), ha('automation.evening', 'Evening  lights')],
    );
    expect(entries.map((entry) => [entry.key, entry.record?.id ?? null])).toEqual([
      ['automation.a', 'linked'],
      ['automation.evening', 'legacy'],
    ]);
  });

  it('never pairs by alias when the record names its own config id, or when the alias is ambiguous', () => {
    const entries = joinAutomationEntries(
      [
        record('gone', { name: 'Porch', haConfigId: 'porch_deleted' }),
        record('twin', { name: 'Twin' }),
      ],
      [ha('automation.porch', 'Porch', 'porch_manual'), ha('automation.twin_1', 'Twin'), ha('automation.twin_2', 'Twin')],
    );
    expect(entries.filter((entry) => entry.record && entry.ha)).toHaveLength(0);
    // Records with nothing in Home Assistant yet still appear, once.
    expect(entries.filter((entry) => !entry.ha).map((entry) => entry.key)).toEqual(['record:gone', 'record:twin']);
  });

  it('gives each Home Assistant automation to one record only', () => {
    const entries = joinAutomationEntries(
      [record('first', { haConfigId: 'x' }), record('second', { linkedHaEntityId: 'automation.x' })],
      [ha('automation.x', 'X', 'x')],
    );
    expect(entries.map((entry) => [entry.key, entry.record?.id])).toEqual([
      ['automation.x', 'first'],
      ['record:second', 'second'],
    ]);
  });
});
