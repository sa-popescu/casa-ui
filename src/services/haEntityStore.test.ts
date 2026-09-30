import { describe, expect, it, vi } from 'vitest';
import type { MockEntityState, MockEntityStateMap } from '../types/ha';
import { createHaEntityStore, entitiesEqual } from './haEntityStore';

function entity(state: string, attributes: Record<string, unknown> = {}): MockEntityState {
  return { state, rawAttributes: { ...attributes } };
}

describe('haEntityStore', () => {
  it('keeps the object of every entity whose data did not change on a full snapshot', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('on', { brightness: 10 }), 'switch.b': entity('off') });
    const lamp = store.getEntity('light.a');
    const plug = store.getEntity('switch.b');

    // A resync maps everything again: new objects, same data for the plug.
    store.replace({ 'light.a': entity('off', { brightness: 10 }), 'switch.b': entity('off') });

    expect(store.getEntity('switch.b')).toBe(plug);
    expect(store.getEntity('light.a')).not.toBe(lamp);
    expect(store.getEntity('light.a')?.state).toBe('off');
  });

  it('keeps the whole map when a snapshot changes nothing', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('on', { hs_color: [10, 20] }) });
    const before = store.getSnapshot();
    const listener = vi.fn();
    store.subscribe(listener);

    store.replace({ 'light.a': entity('on', { hs_color: [10, 20] }) });

    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('tells a subscriber of one entity only about that entity', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('on'), 'sensor.power': entity('10') });
    const lampListener = vi.fn();
    const anyListener = vi.fn();
    store.subscribeEntity('light.a', lampListener);
    store.subscribe(anyListener);

    store.patch({ 'sensor.power': entity('11') });
    expect(lampListener).not.toHaveBeenCalled();
    expect(anyListener).toHaveBeenCalledTimes(1);

    store.patch({ 'light.a': entity('off') });
    expect(lampListener).toHaveBeenCalledTimes(1);
  });

  it('removes entities and reports them as changed', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('on'), 'switch.b': entity('off') });
    const plugListener = vi.fn();
    store.subscribeEntity('switch.b', plugListener);

    store.patch({}, ['switch.b']);

    expect(store.getEntity('switch.b')).toBeUndefined();
    expect(plugListener).toHaveBeenCalledTimes(1);
    expect(Object.keys(store.getSnapshot())).toEqual(['light.a']);
  });

  it('lays the overlay over the view and leaves the raw layer alone', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('off'), 'switch.b': entity('off') });
    const raw = store.getRawEntity('light.a');
    const plug = store.getEntity('switch.b');
    const lampListener = vi.fn();
    store.subscribeEntity('light.a', lampListener);

    store.setOverlay((states: MockEntityStateMap) => ({
      ...states,
      'light.a': { ...states['light.a'], state: 'on' },
    }));

    expect(store.getEntity('light.a')?.state).toBe('on');
    expect(store.getRawEntity('light.a')).toBe(raw);
    expect(store.getEntity('switch.b')).toBe(plug);
    expect(lampListener).toHaveBeenCalledTimes(1);
  });

  it('keeps an overlaid entity when an unrelated entity changes', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('off'), 'sensor.power': entity('10') });
    store.setOverlay((states) => ({ ...states, 'light.a': { ...states['light.a'], state: 'on' } }));
    const pendingLamp = store.getEntity('light.a');
    const lampListener = vi.fn();
    store.subscribeEntity('light.a', lampListener);

    store.patch({ 'sensor.power': entity('12') });

    expect(store.getEntity('light.a')).toBe(pendingLamp);
    expect(lampListener).not.toHaveBeenCalled();
  });

  it('tells raw subscribers about raw changes only', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('off') });
    const rawListener = vi.fn();
    store.subscribeRaw(rawListener);

    store.setOverlay((states) => ({ ...states, 'light.a': { ...states['light.a'], state: 'on' } }));
    expect(rawListener).not.toHaveBeenCalled();

    store.patch({ 'light.a': entity('on') });
    expect(rawListener).toHaveBeenCalledTimes(1);
  });

  it('clears everything and forgets when it was last updated', () => {
    const store = createHaEntityStore();
    store.replace({ 'light.a': entity('on') });
    expect(store.getUpdatedAt()).not.toBeNull();

    store.clear();

    expect(store.getSnapshot()).toEqual({});
    expect(store.getUpdatedAt()).toBeNull();
  });

  it('compares nested attributes by value', () => {
    expect(entitiesEqual(entity('on', { list: [1, { a: 2 }] }), entity('on', { list: [1, { a: 2 }] }))).toBe(true);
    expect(entitiesEqual(entity('on', { list: [1, { a: 2 }] }), entity('on', { list: [1, { a: 3 }] }))).toBe(false);
    expect(entitiesEqual(entity('on', { extra: 1 }), entity('on'))).toBe(false);
  });
});
