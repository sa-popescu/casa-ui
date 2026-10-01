import { describe, expect, it } from 'vitest';
import { normalizeVacuumState, translateVacuumState } from './mainBoardVacuumModel';

describe('mainBoardVacuumModel', () => {
  describe('normalizeVacuumState', () => {
    it('falls back to unknown for empty/undefined input', () => {
      expect(normalizeVacuumState(undefined)).toBe('unknown');
      expect(normalizeVacuumState('   ')).toBe('unknown');
    });

    it('normalizes casing and whitespace', () => {
      expect(normalizeVacuumState('  Cleaning ')).toBe('cleaning');
      expect(normalizeVacuumState('Returning To Base')).toBe('returning');
    });

    it('aliases returning_to_base to returning', () => {
      expect(normalizeVacuumState('returning_to_base')).toBe('returning');
    });

    it('aliases charging to docked', () => {
      expect(normalizeVacuumState('charging')).toBe('docked');
    });

    it('passes through unrecognized states unchanged', () => {
      expect(normalizeVacuumState('error')).toBe('error');
      expect(normalizeVacuumState('idle')).toBe('idle');
    });
  });

  describe('translateVacuumState', () => {
    it('translates every known state', () => {
      expect(translateVacuumState('cleaning')).toBe('Cleaning');
      expect(translateVacuumState('paused')).toBe('Paused');
      expect(translateVacuumState('returning')).toBe('Returning to dock');
      expect(translateVacuumState('docked')).toBe('At dock');
      expect(translateVacuumState('idle')).toBe('Ready');
      expect(translateVacuumState('error')).toBe('Needs attention');
      expect(translateVacuumState('unavailable')).toBe('Unavailable');
    });

    it('follows the locale the caller passes in', () => {
      expect(translateVacuumState('cleaning', 'it')).toBe('Pulizia in corso');
      expect(translateVacuumState('docked', 'ro')).toBe('La stație');
    });

    it('falls back to the unknown state for unrecognized states', () => {
      expect(translateVacuumState('unknown')).toBe('Unknown status');
      expect(translateVacuumState('')).toBe('Unknown status');
    });
  });
});
