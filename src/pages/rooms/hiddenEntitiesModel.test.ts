import { describe, expect, it } from 'vitest';
import { showMovedEntities, toggleHiddenEntity } from './hiddenEntitiesModel';

describe('toggleHiddenEntity', () => {
  it('hides a shown device and shows a hidden one, dropping a room left with none', () => {
    const hidden = toggleHiddenEntity({ office: ['switch.fan'] }, 'kitchen', 'light.ceiling');
    expect(hidden).toEqual({ office: ['switch.fan'], kitchen: ['light.ceiling'] });
    expect(toggleHiddenEntity(hidden, 'kitchen', 'light.ceiling')).toEqual({ office: ['switch.fan'] });
  });
});

describe('showMovedEntities', () => {
  it('shows the devices moved into the room', () => {
    expect(showMovedEntities({ kitchen: ['light.a', 'light.b'] }, 'kitchen', new Set(['light.a']))).toEqual({
      kitchen: ['light.b'],
    });
    expect(showMovedEntities({ kitchen: ['light.a'] }, 'kitchen', new Set(['light.a']))).toEqual({});
  });

  it('returns the same map when none of them was hidden', () => {
    const current = { kitchen: ['light.a'] };
    expect(showMovedEntities(current, 'kitchen', new Set(['light.z']))).toBe(current);
  });
});
