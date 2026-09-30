import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHaRegistryService, type HaRegistryApi, type HaRegistryKind } from './haRegistryService';

function createApi(responses: Record<string, unknown>) {
  const calls: string[] = [];
  const callApi = vi.fn(async (message: Record<string, unknown>) => {
    const type = String(message.type);
    calls.push(type);
    return type in responses ? responses[type] : null;
  }) as unknown as HaRegistryApi;
  return { callApi, calls };
}

function createEvents() {
  let listener: ((kind: HaRegistryKind) => void) | null = null;
  const stop = vi.fn(() => {
    listener = null;
  });
  const source = vi.fn((next: (kind: HaRegistryKind) => void) => {
    listener = next;
    return stop;
  });
  return { source, stop, emit: (kind: HaRegistryKind) => listener?.(kind) };
}

const ENTITIES = [{ entity_id: 'light.a', device_id: 'd1', area_id: null, platform: 'hue' }];
const DEVICES = [{ id: 'd1', name: 'Lamp', area_id: 'kitchen' }];

describe('haRegistryService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('loads what is asked for once, and parses entities and devices', async () => {
    const { callApi, calls } = createApi({
      'config/entity_registry/list': ENTITIES,
      'config/device_registry/list': DEVICES,
    });
    const events = createEvents();
    const service = createHaRegistryService();
    service.connect({ callApi, events: events.source });
    service.require(['entity', 'device']);
    service.require(['entity']);
    await vi.runAllTimersAsync();

    expect(calls).toEqual(['config/entity_registry/list', 'config/device_registry/list']);
    const snapshot = service.getSnapshot();
    expect(snapshot.entities.map((entry) => entry.entityId)).toEqual(['light.a']);
    expect(snapshot.devices[0]?.areaId).toBe('kitchen');
    expect(snapshot.registries.label.loaded).toBe(false);
  });

  it('falls back to the display list for a user who may not read the full one', async () => {
    const { callApi, calls } = createApi({ 'config/entity_registry/list_for_display': { entities: [] } });
    const service = createHaRegistryService();
    service.connect({ callApi, events: createEvents().source });
    service.require(['entity']);
    await vi.runAllTimersAsync();
    expect(calls).toEqual(['config/entity_registry/list', 'config/entity_registry/list_for_display']);
    expect(service.getSnapshot().registries.entity).toEqual({ loaded: true, payload: { entities: [] } });
  });

  it('reloads a registry when Home Assistant reports it changed, once per burst', async () => {
    const { callApi, calls } = createApi({ 'config/entity_registry/list': ENTITIES, 'config/floor_registry/list': [] });
    const events = createEvents();
    const service = createHaRegistryService();
    service.connect({ callApi, events: events.source });
    service.require(['entity']);
    await vi.runAllTimersAsync();
    calls.length = 0;

    events.emit('entity');
    events.emit('entity');
    // Nobody asked for floors: their event is ignored.
    events.emit('floor');
    await vi.runAllTimersAsync();

    expect(calls).toEqual(['config/entity_registry/list']);
  });

  it('polls slowly when the transport cannot deliver events', async () => {
    const { callApi, calls } = createApi({ 'config/device_registry/list': DEVICES });
    const service = createHaRegistryService({ pollIntervalMs: 1000 });
    service.connect({ callApi, events: null });
    service.require(['device']);
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toEqual(['config/device_registry/list']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual(['config/device_registry/list', 'config/device_registry/list']);
    service.disconnect();
  });

  it('forgets everything on disconnect and drops answers from an older connection', async () => {
    let resolveEntities: (value: unknown) => void = () => undefined;
    const callApi = vi.fn(
      () => new Promise((resolve) => {
        resolveEntities = resolve;
      }),
    ) as unknown as HaRegistryApi;
    const events = createEvents();
    const service = createHaRegistryService();
    service.connect({ callApi, events: events.source });
    service.require(['entity']);
    service.disconnect();
    resolveEntities(ENTITIES);
    await vi.runAllTimersAsync();

    expect(service.getSnapshot().connected).toBe(false);
    expect(service.getSnapshot().registries.entity.loaded).toBe(false);
    expect(events.stop).toHaveBeenCalled();
  });

  it('applies a row the app changed itself', async () => {
    const { callApi } = createApi({ 'config/entity_registry/list': ENTITIES });
    const service = createHaRegistryService();
    service.connect({ callApi, events: createEvents().source });
    service.require(['entity']);
    await vi.runAllTimersAsync();

    service.patchRow('entity', 'light.a', { area_id: 'hall' });

    expect(service.getSnapshot().entities[0]?.areaId).toBe('hall');
  });
});
