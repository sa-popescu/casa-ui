import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import { detectHomeAssistantStartup, isRestoredAtStartup, readLastChangedMs } from './haStartup';

const BOOT_MS = Date.parse('2026-09-09T09:43:15.603Z');
const NOW_MS = Date.parse('2026-09-09T09:47:34.761Z');

function entity(lastChanged: string | number | undefined, extra?: Record<string, unknown>) {
  return { rawAttributes: { __last_changed: lastChanged, ...extra } };
}

/**
 * Reproduces the shape measured on the live Raspberry Pi install four minutes
 * after a restart: 779 entities, 754 of them stamped inside the first two
 * minutes, the rest spread over the following few minutes of normal traffic.
 */
function buildRestartedHome(): Record<string, ReturnType<typeof entity>> {
  const states: Record<string, ReturnType<typeof entity>> = {};
  // The burst, spread across the same offsets the real install showed.
  const burstOffsets = [0, 500, 1_000, 3_000, 8_700, 10_400, 12_600, 16_500, 18_600];
  for (let index = 0; index < 754; index += 1) {
    const offset = at(burstOffsets, index % burstOffsets.length);
    states[`light.burst_${index}`] = entity(new Date(BOOT_MS + offset).toISOString());
  }
  // Ordinary traffic afterwards, well outside the burst.
  for (let index = 0; index < 25; index += 1) {
    states[`sensor.busy_${index}`] = entity(
      new Date(BOOT_MS + 70_000 + index * 9_000).toISOString(),
    );
  }
  return states;
}

describe('detectHomeAssistantStartup', () => {
  it('finds the boot instant from the density of last_changed alone', () => {
    const startup = detectHomeAssistantStartup(buildRestartedHome(), { nowMs: NOW_MS });
    expect(startup).not.toBeNull();
    expect(startup?.source).toBe('state-cluster');
    expect(startup?.startedAtMs).toBe(BOOT_MS);
    expect(startup?.entityCount).toBe(754);
    expect(startup?.share).toBeGreaterThan(0.9);
  });

  it('ends the burst where the stamping actually stopped, not at a flat window', () => {
    const startup = detectHomeAssistantStartup(buildRestartedHome(), { nowMs: NOW_MS });
    // Last burst offset is 18.6s; ordinary traffic resumes at 70s and must not
    // be swallowed into the start-up window.
    expect(startup?.settledAtMs).toBe(BOOT_MS + 18_600);
  });

  it('returns null for a home whose states are genuinely spread out', () => {
    const states: Record<string, ReturnType<typeof entity>> = {};
    for (let index = 0; index < 200; index += 1) {
      // One change every ten minutes over a day and a half.
      states[`light.spread_${index}`] = entity(new Date(BOOT_MS - index * 600_000).toISOString());
    }
    expect(detectHomeAssistantStartup(states, { nowMs: NOW_MS })).toBeNull();
  });

  it('does not fire on a handful of entities that happen to share a moment', () => {
    const states: Record<string, ReturnType<typeof entity>> = {};
    for (let index = 0; index < 6; index += 1) {
      states[`light.small_${index}`] = entity(new Date(BOOT_MS).toISOString());
    }
    expect(detectHomeAssistantStartup(states, { nowMs: NOW_MS })).toBeNull();
  });

  it('prefers an uptime entity when one corroborates the cluster', () => {
    const states = buildRestartedHome();
    // The uptime sensor reports a moment slightly before the first entity was
    // stamped, which is what really happens: the core is up before the
    // integrations finish registering.
    states['sensor.home_assistant_uptime'] = {
      ...entity(new Date(BOOT_MS + 2_000).toISOString(), { device_class: 'timestamp' }),
      state: new Date(BOOT_MS - 4_000).toISOString(),
    } as never;

    const startup = detectHomeAssistantStartup(states, { nowMs: NOW_MS });
    expect(startup?.source).toBe('uptime-entity');
    expect(startup?.startedAtMs).toBe(BOOT_MS - 4_000);
  });

  it('ignores an uptime entity whose value the states do not corroborate', () => {
    const states = buildRestartedHome();
    states['sensor.router_uptime'] = {
      ...entity(new Date(BOOT_MS).toISOString(), { device_class: 'timestamp' }),
      // A router that has been up for a month says nothing about Home Assistant.
      state: new Date(BOOT_MS - 30 * 86_400_000).toISOString(),
    } as never;

    const startup = detectHomeAssistantStartup(states, { nowMs: NOW_MS });
    expect(startup?.source).toBe('state-cluster');
    expect(startup?.startedAtMs).toBe(BOOT_MS);
  });

  it('handles an empty or absent state map without throwing', () => {
    expect(detectHomeAssistantStartup({}, { nowMs: NOW_MS })).toBeNull();
    expect(detectHomeAssistantStartup(null, { nowMs: NOW_MS })).toBeNull();
    expect(detectHomeAssistantStartup(undefined, { nowMs: NOW_MS })).toBeNull();
  });

  it('survives entities that carry no last_changed at all', () => {
    const states = buildRestartedHome();
    states['sensor.no_timestamp'] = entity(undefined);
    states['sensor.bad_timestamp'] = entity('not a date' as never);
    expect(detectHomeAssistantStartup(states, { nowMs: NOW_MS })?.startedAtMs).toBe(BOOT_MS);
  });
});

describe('isRestoredAtStartup', () => {
  const startup = detectHomeAssistantStartup(buildRestartedHome(), { nowMs: NOW_MS });

  it('claims the whole burst, from its first entity to its last', () => {
    expect(isRestoredAtStartup(BOOT_MS, startup)).toBe(true);
    expect(isRestoredAtStartup(BOOT_MS + 18_600, startup)).toBe(true);
  });

  it('leaves a change made after the burst alone', () => {
    expect(isRestoredAtStartup(BOOT_MS + 70_000, startup)).toBe(false);
  });

  it('is false when nothing was detected, so durations are taken at face value', () => {
    expect(isRestoredAtStartup(BOOT_MS, null)).toBe(false);
    expect(isRestoredAtStartup(undefined, startup)).toBe(false);
  });
});

describe('readLastChangedMs', () => {
  it('reads the __last_changed passthrough that services/haLive.ts attaches', () => {
    expect(readLastChangedMs(entity('2026-09-09T09:43:15.603Z'))).toBe(BOOT_MS);
    expect(readLastChangedMs(entity(BOOT_MS))).toBe(BOOT_MS);
    expect(readLastChangedMs(entity(undefined))).toBeUndefined();
    expect(readLastChangedMs(undefined)).toBeUndefined();
  });
});
