import { describe, expect, it } from 'vitest';
import type { HaEntityStateMap } from '../../../types/ha';
import { collectUpdateEntities } from './updateEntitiesModel';

describe('collectUpdateEntities', () => {
  it('lists the update entities, the available ones first, with their versions', () => {
    const states: HaEntityStateMap = {
      'update.zigbee2mqtt': { state: 'off', rawAttributes: { installed_version: '2.1.0' } },
      'sensor.cpu': { state: '12' },
      'update.home_assistant_core': {
        state: 'on',
        rawAttributes: { friendly_name: 'Core', installed_version: '2026.10.1', latest_version: '2026.11.0' },
      },
    };
    const updates = collectUpdateEntities(states);
    expect(updates.map((update) => update.entityId)).toEqual(['update.home_assistant_core', 'update.zigbee2mqtt']);
    expect(updates[0]).toMatchObject({ title: 'Core', available: true, installed: '2026.10.1', latest: '2026.11.0' });
    // Without a friendly name the title comes from the entity id.
    expect(updates[1]).toMatchObject({ title: 'Zigbee2mqtt', available: false, inProgress: false, percentage: null });
  });

  it('reads the install progress from update_percentage, or from a numeric in_progress', () => {
    const states: HaEntityStateMap = {
      'update.a': { state: 'on', rawAttributes: { in_progress: true, update_percentage: 140 } },
      'update.b': { state: 'on', rawAttributes: { in_progress: 35 } },
      'update.c': { state: 'on', rawAttributes: { in_progress: true } },
    };
    const byId = Object.fromEntries(collectUpdateEntities(states).map((update) => [update.entityId, update]));
    expect(byId['update.a']).toMatchObject({ inProgress: true, percentage: 100 });
    expect(byId['update.b']).toMatchObject({ inProgress: true, percentage: 35 });
    expect(byId['update.c']).toMatchObject({ inProgress: true, percentage: null });
  });
});
