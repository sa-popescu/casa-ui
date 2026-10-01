import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEntity } from './useHaEntities';
import { classifySharedDocumentFailure } from '../services/haSharedDocuments';
import {
  HOUSE_MODES_ACTIVATE_TYPE,
  HOUSE_MODES_GET_TYPE,
  HOUSE_MODES_SET_TYPE,
  parseHouseModeActivation,
  parseHouseModesSnapshot,
  type HouseMode,
  type HouseModeActivation,
  type HouseModesSnapshot,
} from '../services/houseModes';

/**
 * The house modes as the integration keeps them, for Home's mode buttons and
 * the Settings editor. The mode the house is in follows the select entity
 * live; the list is read again when that entity's options change (another
 * device saved), after a save here, and when the page comes back into view.
 */

export type HouseModesCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

export type HouseModesStatus = 'loading' | 'ready' | 'offline' | 'unsupported' | 'unauthorized' | 'error';
export type HouseModesFailure = 'offline' | 'unsupported' | 'unauthorized' | 'not_found' | 'error';

export type HouseModeActivationOutcome =
  | { status: 'done'; result: HouseModeActivation }
  | { status: 'failed'; reason: HouseModesFailure; message?: string };

export type HouseModesSaveOutcome =
  | { status: 'saved'; snapshot: HouseModesSnapshot }
  | { status: 'conflict'; snapshot: HouseModesSnapshot }
  | { status: 'failed'; reason: HouseModesFailure; message?: string };

// A list read this long ago is read again when the page comes back into view.
const STALE_AFTER_MS = 60_000;

// Every mounted reader adopts a list saved by another one (Settings and Home
// are both open on a wide screen).
const savedListeners = new Set<(snapshot: HouseModesSnapshot) => void>();

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return '';
}

export function classifyHouseModesFailure(error: unknown, connected: boolean): HouseModesFailure {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  if (code === 'not_found') return 'not_found';
  return classifySharedDocumentFailure(error, connected);
}

function namesOf(modes: readonly HouseMode[]) {
  return modes.map((mode) => mode.name).join('\u0000');
}

function liveOptions(value: unknown) {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string') ? value.join('\u0000') : null;
}

export function useHouseModes({
  callApi,
  connected,
  enabled = true,
}: {
  callApi: HouseModesCaller | undefined;
  connected: boolean;
  enabled?: boolean;
}) {
  const [snapshot, setSnapshot] = useState<HouseModesSnapshot | null>(null);
  const [status, setStatus] = useState<HouseModesStatus>(connected ? 'loading' : 'offline');
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const callApiRef = useRef(callApi);
  callApiRef.current = callApi;
  const connectedRef = useRef(connected);
  connectedRef.current = connected;
  const loadedAtRef = useRef(0);
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    const caller = callApiRef.current;
    if (!caller || !connectedRef.current) {
      setStatus('offline');
      return;
    }
    const request = ++requestRef.current;
    setStatus((current) => (current === 'ready' ? current : 'loading'));
    try {
      const answer = await caller({ type: HOUSE_MODES_GET_TYPE }, { reportError: false, throwOnError: true });
      if (request !== requestRef.current) return;
      const parsed = parseHouseModesSnapshot(answer);
      if (!parsed) {
        setStatus('error');
        return;
      }
      loadedAtRef.current = Date.now();
      setSnapshot(parsed);
      setStatus('ready');
    } catch (error) {
      if (request !== requestRef.current) return;
      const reason = classifyHouseModesFailure(error, connectedRef.current);
      setStatus(reason === 'not_found' ? 'error' : reason);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (!connected) {
      setStatus('offline');
      return;
    }
    void reload();
  }, [connected, enabled, reload]);

  useEffect(() => {
    if (!enabled) return undefined;
    const adopt = (next: HouseModesSnapshot) => {
      loadedAtRef.current = Date.now();
      setSnapshot(next);
      setStatus('ready');
    };
    savedListeners.add(adopt);
    return () => {
      savedListeners.delete(adopt);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - loadedAtRef.current > STALE_AFTER_MS) void reload();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [enabled, reload]);

  // The select entity: the live mode, and a hint that the list changed.
  const entity = useEntity(snapshot?.entityId ?? null);
  const options = liveOptions(entity?.rawAttributes?.options);
  const knownNames = snapshot ? namesOf(snapshot.modes) : null;
  useEffect(() => {
    if (!enabled || options === null || knownNames === null || options === knownNames) return;
    void reload();
  }, [enabled, knownNames, options, reload]);

  const liveModeId = entity?.rawAttributes?.mode_id;
  const activeModeId = useMemo(() => {
    if (!snapshot) return null;
    if (entity && entity.state !== 'unavailable') {
      return typeof liveModeId === 'string' && snapshot.modes.some((mode) => mode.id === liveModeId) ? liveModeId : null;
    }
    return snapshot.activeMode;
  }, [entity, liveModeId, snapshot]);

  const activate = useCallback(async (modeId: string): Promise<HouseModeActivationOutcome> => {
    const caller = callApiRef.current;
    if (!caller || !connectedRef.current) return { status: 'failed', reason: 'offline' };
    setActivatingId(modeId);
    try {
      const answer = await caller({ type: HOUSE_MODES_ACTIVATE_TYPE, mode_id: modeId }, { reportError: false, throwOnError: true });
      const result = parseHouseModeActivation(answer);
      if (!result) return { status: 'failed', reason: 'error' };
      setSnapshot((current) => (current ? { ...current, activeMode: result.modeId, lastActivation: result } : current));
      return { status: 'done', result };
    } catch (error) {
      return {
        status: 'failed',
        reason: classifyHouseModesFailure(error, connectedRef.current),
        message: errorMessage(error) || undefined,
      };
    } finally {
      setActivatingId((current) => (current === modeId ? null : current));
    }
  }, []);

  // `basedOn` is the fingerprint of the list the edit started from, not the
  // newest one read since: another device's save then comes back as a conflict.
  const save = useCallback(
    async (modes: HouseMode[], basedOn: string): Promise<HouseModesSaveOutcome> => {
      const caller = callApiRef.current;
      if (!caller || !connectedRef.current) return { status: 'failed', reason: 'offline' };
      try {
        const answer = await caller(
          { type: HOUSE_MODES_SET_TYPE, modes, expected_fingerprint: basedOn },
          { reportError: false, throwOnError: true },
        );
        const parsed = parseHouseModesSnapshot(answer);
        const saveStatus = answer && typeof answer === 'object' ? (answer as { status?: unknown }).status : undefined;
        if (!parsed || (saveStatus !== 'saved' && saveStatus !== 'conflict')) return { status: 'failed', reason: 'error' };
        savedListeners.forEach((listener) => listener(parsed));
        return { status: saveStatus, snapshot: parsed };
      } catch (error) {
        return {
          status: 'failed',
          reason: classifyHouseModesFailure(error, connectedRef.current),
          message: errorMessage(error) || undefined,
        };
      }
    },
    [],
  );

  return { snapshot, status, activeModeId, activatingId, reload, activate, save };
}

export type HouseModesState = ReturnType<typeof useHouseModes>;
