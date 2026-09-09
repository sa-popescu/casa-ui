import { describe, expect, it } from 'vitest';
import {
  formatLockoutRemaining,
  isLockoutHoldActive,
  parseLightLockoutConfig,
  parseTimerDuration,
  pruneLightLockoutConfig,
  resolveLightLockoutBinding,
  resolveLightLockoutState,
  resolveLockoutRemainingMs,
  suggestLockoutCandidates,
} from './lightLockouts';
import type { MockEntityState, MockEntityStateMap } from '../types/ha';

function state(partial: Partial<MockEntityState> & { state: string }): MockEntityState {
  return partial as MockEntityState;
}

describe('isLockoutHoldActive', () => {
  it('does not claim a hold from a state that has not arrived', () => {
    expect(isLockoutHoldActive(undefined)).toBe(false);
  });

  it('reads the truthiness the domains actually publish', () => {
    expect(isLockoutHoldActive(state({ state: 'on' }))).toBe(true);
    expect(isLockoutHoldActive(state({ state: 'active' }))).toBe(true);
    expect(isLockoutHoldActive(state({ state: 'off' }))).toBe(false);
    expect(isLockoutHoldActive(state({ state: 'idle' }))).toBe(false);
    expect(isLockoutHoldActive(state({ state: 'unavailable' }))).toBe(false);
    expect(isLockoutHoldActive(state({ state: '12' }))).toBe(true);
    expect(isLockoutHoldActive(state({ state: '0' }))).toBe(false);
  });
});

describe('resolveLockoutRemainingMs', () => {
  const now = Date.parse('2026-09-09T10:00:00Z');

  it('counts down from the absolute instant a running timer publishes', () => {
    const remaining = resolveLockoutRemainingMs(
      state({ state: 'active', rawAttributes: { finishes_at: '2026-09-09T10:05:00+00:00' } }),
      now,
    );
    expect(remaining).toBe(5 * 60 * 1000);
  });

  it('uses the frozen remaining only for a paused timer', () => {
    expect(
      resolveLockoutRemainingMs(state({ state: 'paused', rawAttributes: { remaining: '0:04:32' } }), now),
    ).toBe(272000);
  });

  it('reports nothing rather than inventing a duration', () => {
    expect(resolveLockoutRemainingMs(state({ state: 'active' }), now)).toBeNull();
    expect(resolveLockoutRemainingMs(state({ state: 'idle' }), now)).toBeNull();
    expect(resolveLockoutRemainingMs(undefined, now)).toBeNull();
    expect(parseTimerDuration('nonsense')).toBeNull();
  });
});

describe('formatLockoutRemaining', () => {
  it('keeps the seconds a short hold is measured in', () => {
    expect(formatLockoutRemaining(272000)).toBe('4:32');
    expect(formatLockoutRemaining(3872000)).toBe('1:04:32');
    expect(formatLockoutRemaining(0)).toBe('0:00');
  });
});

describe('binding resolution', () => {
  const config = parseLightLockoutConfig({
    byRoom: { hol: { holdEntityId: 'input_boolean.hol_lumini_blocate', timerEntityId: 'timer.hol_lumini_blocate' } },
    byLight: { 'light.dressing': { holdEntityId: 'input_boolean.dressing_lumini_blocate' } },
  });

  it('lets a per-light binding win over the room binding', () => {
    expect(resolveLightLockoutBinding(config, 'light.dressing', 'hol')?.scope).toBe('light');
    expect(resolveLightLockoutBinding(config, 'light.hol_tavan', 'hol')?.scope).toBe('room');
    expect(resolveLightLockoutBinding(config, 'light.hol_tavan', null)).toBeNull();
  });

  it('reports a held light with the time its timer published', () => {
    const now = Date.parse('2026-09-09T10:00:00Z');
    const states: MockEntityStateMap = {
      'input_boolean.hol_lumini_blocate': state({ state: 'on' }),
      'timer.hol_lumini_blocate': state({
        state: 'active',
        rawAttributes: { finishes_at: '2026-09-09T10:01:00+00:00' },
      }),
    };
    const resolved = resolveLightLockoutState(config, 'light.hol_tavan', 'hol', states, now);
    expect(resolved?.isHeld).toBe(true);
    expect(resolved?.remainingMs).toBe(60000);
  });

  it('is not held when the hold entity is off', () => {
    const states: MockEntityStateMap = { 'input_boolean.hol_lumini_blocate': state({ state: 'off' }) };
    expect(resolveLightLockoutState(config, 'light.hol_tavan', 'hol', states)?.isHeld).toBe(false);
  });
});

describe('parseLightLockoutConfig', () => {
  it('rejects anything that is not a pair of entity ids', () => {
    expect(parseLightLockoutConfig(null)).toEqual({ byRoom: {}, byLight: {} });
    expect(parseLightLockoutConfig({ byLight: { 'light.a': { holdEntityId: 'nonsense' } } })).toEqual({
      byRoom: {},
      byLight: {},
    });
    expect(
      parseLightLockoutConfig({ byLight: { 'light.a': { holdEntityId: 'input_boolean.b', timerEntityId: 'x' } } }),
    ).toEqual({ byRoom: {}, byLight: { 'light.a': { holdEntityId: 'input_boolean.b' } } });
  });
});

describe('pruneLightLockoutConfig', () => {
  it('drops bindings whose room, light or hold entity no longer exists', () => {
    const pruned = pruneLightLockoutConfig(
      {
        byRoom: { gone: { holdEntityId: 'input_boolean.a' }, hol: { holdEntityId: 'input_boolean.a' } },
        byLight: { 'light.gone': { holdEntityId: 'input_boolean.a' } },
      },
      new Set(['hol']),
      new Set(['input_boolean.a']),
    );
    expect(pruned).toEqual({ byRoom: { hol: { holdEntityId: 'input_boolean.a' } }, byLight: {} });
  });

  it('keeps a binding whose timer vanished, minus the timer', () => {
    const pruned = pruneLightLockoutConfig(
      { byRoom: {}, byLight: { 'light.a': { holdEntityId: 'input_boolean.b', timerEntityId: 'timer.gone' } } },
      new Set(),
      new Set(['light.a', 'input_boolean.b']),
    );
    expect(pruned.byLight['light.a']).toEqual({ holdEntityId: 'input_boolean.b' });
  });
});

describe('suggestLockoutCandidates', () => {
  it('orders by shared entity-id tokens without ever excluding a candidate', () => {
    const ordered = suggestLockoutCandidates('light.hol_tavan', [
      'input_boolean.dressing_lumini_blocate',
      'input_boolean.hol_lumini_blocate',
      'input_boolean.mod_vacanta',
    ]);
    expect(ordered[0]).toBe('input_boolean.hol_lumini_blocate');
    expect(ordered).toHaveLength(3);
  });
});
