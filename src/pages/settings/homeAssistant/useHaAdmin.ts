// Reading and changing Home Assistant's own settings through the Casa UI
// integration (casaui/ha/*): one resource read when its page opens and again
// on request, and the actions with the one feedback line they share.

import { useCallback, useEffect, useRef, useState } from 'react';
import { classifySharedDocumentFailure } from '../../../services/haSharedDocuments';
import type { SettingsHouse } from '../settingsPageTypes';

export type HaAdminFailure = 'offline' | 'unsupported' | 'unauthorized' | 'error';

export type HaAdminResource<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T; refreshing: boolean }
  | { status: HaAdminFailure };

/** Why a call failed, in the words Home Assistant used, for the feedback line. */
export function haAdminErrorMessage(error: unknown): string | null {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  return null;
}

export function useHaAdminResource<T>(
  house: Pick<SettingsHouse, 'connected' | 'callApi'>,
  message: Record<string, unknown>,
  parse: (value: unknown) => T | null,
  // false holds the read back (the reader is not an administrator, or nothing asked yet).
  enabled = true,
) {
  const { connected, callApi } = house;
  const [state, setState] = useState<HaAdminResource<T>>({ status: 'loading' });
  const requestRef = useRef(0);
  const messageKey = JSON.stringify(message);
  const parseRef = useRef(parse);
  parseRef.current = parse;

  const refresh = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!enabled) return;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    try {
      const answer = await callApi(JSON.parse(messageKey) as Record<string, unknown>, {
        reportError: false,
        throwOnError: true,
      });
      if (requestRef.current !== requestId) return;
      const value = parseRef.current(answer);
      setState(value === null ? { status: 'error' } : { status: 'ready', value, refreshing: false });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState({ status: classifySharedDocumentFailure(error, connected) });
    }
  }, [callApi, connected, enabled, messageKey]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}

export type HaAdminFeedback = { tone: 'ok' | 'danger'; text: string } | null;

/** Runs one change at a time and keeps the line that says how it went. */
export function useHaAdminAction(house: Pick<SettingsHouse, 'connected' | 'callApi'>, failedText: string) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<HaAdminFeedback>(null);

  const run = useCallback(
    async (key: string, message: Record<string, unknown>, okText: string | null): Promise<unknown> => {
      if (!house.callApi || !house.connected) {
        setFeedback({ tone: 'danger', text: failedText });
        return undefined;
      }
      setBusyKey(key);
      setFeedback(null);
      try {
        const answer = await house.callApi(message, { reportError: false, throwOnError: true });
        if (okText) setFeedback({ tone: 'ok', text: okText });
        return answer ?? true;
      } catch (error) {
        setFeedback({ tone: 'danger', text: haAdminErrorMessage(error) ?? failedText });
        return undefined;
      } finally {
        setBusyKey(null);
      }
    },
    [failedText, house],
  );

  return { run, busyKey, feedback, setFeedback };
}
