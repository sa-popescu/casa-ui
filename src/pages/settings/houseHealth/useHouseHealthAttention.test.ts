import { describe, expect, it } from 'vitest';
import { entityIdOfItemId } from '../../../components/homeAttention/homeAttentionSuppressions';
import {
  buildHouseHealthAttentionItem,
  countsFromSummary,
  HOUSE_HEALTH_ATTENTION_PREFIX,
  HOUSE_HEALTH_ROUTE,
} from './useHouseHealthAttention';

const t = (key: string, parameters: { count: number }) => `${key}:${parameters.count}`;

describe('the House health inbox item', () => {
  it('appears only while something is critical, with the page’s count, and opens the page', () => {
    expect(buildHouseHealthAttentionItem(countsFromSummary({ attentionCount: 5, criticalCount: 0, criticalIds: [] }), t)).toBeNull();

    const item = buildHouseHealthAttentionItem(
      countsFromSummary({ attentionCount: 5, criticalCount: 2, criticalIds: ['battery:sensor.a', 'integration:x'] }),
      t,
    );
    expect(item).toMatchObject({
      severity: 'warning',
      category: 'availability',
      title: 'houseHealth.attention.title:5',
      description: 'houseHealth.attention.description:2',
      route: HOUSE_HEALTH_ROUTE,
    });
    expect(item?.id.startsWith(`${HOUSE_HEALTH_ATTENTION_PREFIX}:`)).toBe(true);
    // Never read as an entity id, so an Ignore is not pruned away.
    expect(entityIdOfItemId(item?.id ?? '')).toBeNull();
  });

  it('keeps its id while the critical problems stay the same, and changes it for a new one', () => {
    const idFor = (criticalIds: string[], attentionCount = 3) =>
      buildHouseHealthAttentionItem(countsFromSummary({ attentionCount, criticalCount: criticalIds.length, criticalIds }), t)?.id;
    const first = idFor(['battery:sensor.a']);
    expect(idFor(['battery:sensor.a'], 7)).toBe(first);
    expect(idFor(['battery:sensor.a', 'integration:x'])).not.toBe(first);
    // Only a hash leaves the device with a dismissal.
    expect(first).not.toContain('sensor.a');
  });
});
