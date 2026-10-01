// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { HomeAttentionItem } from './homeAttentionEngine';
import {
  getHomeAttentionItemFingerprint,
  isHomeAttentionItemSuppressed,
  readHomeAttentionSuppressions,
  resolveHomeAttentionSnoozeUntil,
  saveHomeAttentionSuppressions,
  normalizeHomeAttentionSuppressions,
  setHomeAttentionSuppressions,
  useHomeAttentionSuppressions,
} from './homeAttentionSuppressions';
import { at } from '../../test/must';

const NOW = Date.parse('2026-07-30T10:00:00');
const warningItem: HomeAttentionItem = {
  id: 'opening:binary_sensor.window',
  severity: 'warning',
  category: 'opening',
  title: 'Finestra aperta',
  description: 'Apertura rilevata.',
  entityId: 'binary_sensor.window',
  activeSince: NOW - 20 * 60_000,
};

beforeEach(() => {
  window.localStorage.clear();
  setHomeAttentionSuppressions([]);
});

describe('homeAttentionSuppressions', () => {
  it('snoozes a non-critical item only until the selected deadline', () => {
    const until = resolveHomeAttentionSnoozeUntil('hour', NOW);
    const suppressions = saveHomeAttentionSuppressions(
      [{
        itemId: warningItem.id,
        fingerprint: getHomeAttentionItemFingerprint(warningItem),
        mode: 'snooze',
        until,
      }],
      window.localStorage,
      NOW,
    );

    expect(isHomeAttentionItemSuppressed(warningItem, suppressions, NOW)).toBe(true);
    expect(isHomeAttentionItemSuppressed(warningItem, suppressions, until)).toBe(false);
    expect(readHomeAttentionSuppressions(window.localStorage, until)).toEqual([]);
  });

  it('keeps an ignored item ignored when a restart resets its start time or its value moves', () => {
    const suppressions = [{
      itemId: warningItem.id,
      fingerprint: getHomeAttentionItemFingerprint(warningItem),
      mode: 'until_change' as const,
    }];
    const afterRestart = { ...warningItem, activeSince: warningItem.activeSince! + 60_000, value: 19 };

    expect(isHomeAttentionItemSuppressed(warningItem, suppressions, NOW)).toBe(true);
    expect(isHomeAttentionItemSuppressed(afterRestart, suppressions, NOW)).toBe(true);
  });

  it('ignores several items in one go, leaving critical ones alone', () => {
    const second = { ...warningItem, id: 'battery:sensor.door', category: 'battery' as const };
    const critical = { ...warningItem, id: 'safety:binary_sensor.leak', severity: 'critical' as const, category: 'safety' as const };
    const { result } = renderHook(() => useHomeAttentionSuppressions());

    act(() => result.current.suppressItems([warningItem, second, critical], 'until_change'));

    expect(result.current.suppressions.map((entry) => entry.itemId).sort()).toEqual([second.id, warningItem.id].sort());
    expect(readHomeAttentionSuppressions(window.localStorage, NOW)).toHaveLength(2);
  });

  it('never suppresses a critical safety item', () => {
    const criticalItem = {
      ...warningItem,
      severity: 'critical' as const,
      category: 'safety' as const,
    };
    expect(isHomeAttentionItemSuppressed(
      criticalItem,
      [{
        itemId: criticalItem.id,
        fingerprint: getHomeAttentionItemFingerprint(criticalItem),
        mode: 'until_change',
      }],
      NOW,
    )).toBe(false);
  });
  it('upgrades dismissals stored with the older fingerprint', () => {
    const upgraded = at(normalizeHomeAttentionSuppressions([
      { itemId: warningItem.id, fingerprint: 'opening:binary_sensor.window|Finestra aperta|123|', mode: 'until_change' },
    ]), 0);
    expect(isHomeAttentionItemSuppressed(warningItem, [upgraded], NOW)).toBe(true);
  });

  it('keeps a muted alert while it is resolved, and drops it when its entity leaves Home Assistant', () => {
    const { result } = renderHook(() => useHomeAttentionSuppressions());
    act(() => result.current.suppressItem(warningItem, 'until_change'));

    act(() => result.current.pruneSuppressions([], new Set(['binary_sensor.window']), NOW));
    expect(result.current.suppressions).toHaveLength(1);

    act(() => result.current.pruneSuppressions([], new Set(['sensor.other']), NOW));
    expect(result.current.suppressions).toHaveLength(0);
  });

});
