import { useCallback, useEffect, useRef, useState } from 'react';
import { classifySharedDocumentFailure } from '../../../services/haSharedDocuments';
import {
  NOTIFICATIONS_GET_TYPE,
  NOTIFICATIONS_HISTORY_TYPE,
  NOTIFICATIONS_SCHEMA,
  NOTIFICATIONS_SET_TYPE,
  NOTIFICATIONS_SUMMARY_TYPE,
  NOTIFICATIONS_TEST_TYPE,
  NOTIFICATIONS_VERSION,
  parseNotificationTestAnswer,
  parseNotificationsHistory,
  parseNotificationsSummary,
  parseNotificationsSnapshot,
  parseNotificationsWriteAnswer,
  type NotificationHistoryEntry,
  type NotificationRule,
  type NotificationRuleOverview,
  type NotificationTestAnswer,
  type NotificationsSnapshot,
} from '../../../services/notificationRulesProtocol';

export type NotificationsApiCaller = (
  message: Record<string, unknown>,
  options?: { reportError?: boolean; throwOnError?: boolean },
) => Promise<unknown>;

type Failure = 'offline' | 'unsupported' | 'unauthorized' | 'error';

export type NotificationRulesState =
  | { status: 'loading' }
  | { status: 'ready'; snapshot: NotificationsSnapshot; refreshing: boolean }
  | { status: Failure };

export type SaveOutcome = 'saved' | 'conflict' | Failure;

const CALL_OPTIONS = { reportError: false, throwOnError: true } as const;
// A conflict means another administrator saved meanwhile: the change is
// applied again to their rules. Two conflicts in a row are left to the person.
const SAVE_ATTEMPTS = 2;

/**
 * The house's notification rules (casaui/notifications/get and set). A save
 * is a change applied to the rules as stored, never a whole list from this
 * screen, so a toggle here and an edit on another device both survive.
 */
export function useNotificationRules({ connected, callApi }: { connected: boolean; callApi?: NotificationsApiCaller }) {
  const [state, setState] = useState<NotificationRulesState>({ status: 'loading' });
  const requestRef = useRef(0);
  const snapshotRef = useRef<NotificationsSnapshot | null>(null);

  const refresh = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    try {
      const answer = await callApi({ type: NOTIFICATIONS_GET_TYPE }, CALL_OPTIONS);
      if (requestRef.current !== requestId) return;
      const snapshot = parseNotificationsSnapshot(answer);
      snapshotRef.current = snapshot;
      setState(snapshot ? { status: 'ready', snapshot, refreshing: false } : { status: 'error' });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState({ status: classifySharedDocumentFailure(error, connected) });
    }
  }, [callApi, connected]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (change: (rules: NotificationRule[]) => NotificationRule[]): Promise<SaveOutcome> => {
      let base = snapshotRef.current;
      if (!connected || !callApi) return 'offline';
      if (!base) return 'error';
      for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
        const value = { schema: NOTIFICATIONS_SCHEMA, version: NOTIFICATIONS_VERSION, rules: change(base.document.rules) };
        let answer: unknown;
        try {
          answer = await callApi(
            { type: NOTIFICATIONS_SET_TYPE, value, expected_fingerprint: base.fingerprint },
            CALL_OPTIONS,
          );
        } catch (error) {
          return classifySharedDocumentFailure(error, connected);
        }
        const parsed = parseNotificationsWriteAnswer(answer);
        if (!parsed) return 'error';
        base = { ...base, ...parsed.stored };
        snapshotRef.current = base;
        const next = base;
        setState({ status: 'ready', snapshot: next, refreshing: false });
        if (parsed.status === 'saved') {
          // The rule status (last sent, entities found) comes with a fresh read.
          void refresh();
          return 'saved';
        }
      }
      return 'conflict';
    },
    [callApi, connected, refresh],
  );

  const sendTest = useCallback(
    async (recipient: string): Promise<NotificationTestAnswer | Failure> => {
      if (!connected || !callApi) return 'offline';
      try {
        const answer = await callApi({ type: NOTIFICATIONS_TEST_TYPE, recipient }, CALL_OPTIONS);
        return parseNotificationTestAnswer(answer) ?? 'error';
      } catch (error) {
        return classifySharedDocumentFailure(error, connected);
      }
    },
    [callApi, connected],
  );

  return { state, refresh, save, sendTest };
}

export type NotificationHistoryState =
  | { status: 'loading' }
  | { status: 'ready'; entries: NotificationHistoryEntry[]; refreshing: boolean }
  | { status: Failure };

/** The last notifications, tests and button presses (casaui/notifications/history). */
export function useNotificationHistory({ connected, callApi }: { connected: boolean; callApi?: NotificationsApiCaller }) {
  const [state, setState] = useState<NotificationHistoryState>({ status: 'loading' });
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
    try {
      const answer = await callApi({ type: NOTIFICATIONS_HISTORY_TYPE }, CALL_OPTIONS);
      if (requestRef.current !== requestId) return;
      const entries = parseNotificationsHistory(answer);
      setState(entries ? { status: 'ready', entries, refreshing: false } : { status: 'error' });
    } catch (error) {
      if (requestRef.current !== requestId) return;
      setState({ status: classifySharedDocumentFailure(error, connected) });
    }
  }, [callApi, connected]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { state, refresh };
}

export type NotificationSummaryState =
  | { status: 'loading' }
  | { status: 'ready'; rules: NotificationRuleOverview[] }
  | { status: Failure };

/** The rules as a member reads them (casaui/notifications/summary). */
export function useNotificationSummary({ connected, callApi }: { connected: boolean; callApi?: NotificationsApiCaller }) {
  const [state, setState] = useState<NotificationSummaryState>({ status: 'loading' });
  const requestRef = useRef(0);

  useEffect(() => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    if (!connected || !callApi) {
      setState({ status: 'offline' });
      return;
    }
    setState({ status: 'loading' });
    callApi({ type: NOTIFICATIONS_SUMMARY_TYPE }, CALL_OPTIONS)
      .then((answer) => {
        if (requestRef.current !== requestId) return;
        const rules = parseNotificationsSummary(answer);
        setState(rules ? { status: 'ready', rules } : { status: 'error' });
      })
      .catch((error: unknown) => {
        if (requestRef.current !== requestId) return;
        setState({ status: classifySharedDocumentFailure(error, connected) });
      });
  }, [callApi, connected]);

  return state;
}
