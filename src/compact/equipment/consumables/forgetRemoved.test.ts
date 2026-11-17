import { describe, expect, it, vi } from 'vitest';
import { forgetRemovedConsumables } from './forgetRemoved';

const dates = {
  humidifier: { c1: { at: 1, by: 'Sam' }, c2: { at: 2, by: 'Sam' } },
  fridge: { c1: { at: 3, by: 'Sam' }, c3: { at: 4, by: 'Sam' } },
};

describe('the dates of removed consumables', () => {
  it('are dropped wherever they are kept, or on one device only', async () => {
    const callApi = vi.fn(async (_message: Record<string, unknown>) => ({ forgotten: true }));
    await forgetRemovedConsumables(callApi, dates, new Set(['c1']));
    expect(callApi.mock.calls.map(([message]) => message)).toEqual([
      { type: 'casaui/consumables/forget', device_id: 'humidifier', consumable_id: 'c1' },
      { type: 'casaui/consumables/forget', device_id: 'fridge', consumable_id: 'c1' },
    ]);
    callApi.mockClear();
    await forgetRemovedConsumables(callApi, dates, new Set(['c1', 'c3']), new Set(['fridge']));
    expect(callApi.mock.calls.map(([message]) => message.consumable_id)).toEqual(['c1', 'c3']);
  });

  it('are left alone when nothing was removed, and a refusal stops nothing', async () => {
    const callApi = vi.fn(async () => {
      throw new Error('unauthorized');
    });
    await forgetRemovedConsumables(callApi, dates, new Set());
    expect(callApi).not.toHaveBeenCalled();
    await expect(forgetRemovedConsumables(callApi, dates, new Set(['c2']))).resolves.toBeUndefined();
  });
});
