import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { DeviceCommandStatus } from '../../hooks/useDeviceCommandCoordinator';
import type { HaConnectionStatus } from '../../services/haConnectionState';
import { useI18n } from '../../i18n/I18nProvider';
import {
  CONNECTION_LOST_GRACE_MS,
  CONNECTION_TOAST_GROUP,
  commandStatusSignature,
  commandToastDraft,
  connectionBackDraft,
  connectionLostDraft,
  isConnectionLoss,
  isFreshCommandStatus,
} from './commandToastModel';
import {
  EMPTY_TOAST_QUEUE,
  dismissToast,
  dismissToastGroup,
  enqueueToast,
  visibleToasts,
  type ToastDraft,
  type ToastQueueState,
} from './toastQueue';
import { subscribeToasts } from './toastBus';

type QueueAction =
  | { type: 'enqueue'; draft: ToastDraft; now: number }
  | { type: 'dismiss'; id: string }
  | { type: 'dismissGroup'; group: string };

function queueReducer(state: ToastQueueState, action: QueueAction): ToastQueueState {
  switch (action.type) {
    case 'enqueue':
      return enqueueToast(state, action.draft, action.now);
    case 'dismiss':
      return dismissToast(state, action.id);
    case 'dismissGroup':
      return dismissToastGroup(state, action.group);
    default:
      return state;
  }
}

function isPageHidden() {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * Watches the command coordinator and the Home Assistant connection, and keeps
 * the few toasts worth showing. Everything else stays where it already is: on
 * the tiles and in the Activity inbox.
 */
export function useCommandToasts({
  statuses,
  haStatus,
  resolveName,
}: {
  statuses: Record<string, DeviceCommandStatus>;
  haStatus: HaConnectionStatus;
  resolveName: (entityId: string) => string;
}) {
  const { t } = useI18n();
  const [queue, dispatch] = useReducer(queueReducer, EMPTY_TOAST_QUEUE);
  const translateRef = useRef(t);
  translateRef.current = t;
  const resolveNameRef = useRef(resolveName);
  resolveNameRef.current = resolveName;

  // The coordinator keeps settled statuses around, so each one is handled once
  // per change rather than on every render.
  const handledRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const now = Date.now();
    Object.values(statuses).forEach((status) => {
      const signature = commandStatusSignature(status);
      if (handledRef.current[status.key] === signature) return;
      handledRef.current[status.key] = signature;
      if (!isFreshCommandStatus(status, now)) return;
      const draft = commandToastDraft(status, resolveNameRef.current(status.entityId), translateRef.current);
      if (draft) dispatch({ type: 'enqueue', draft, now });
    });
  }, [statuses]);

  const hadConnectionRef = useRef(haStatus === 'connected');
  const lostShownRef = useRef(false);
  const lostTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const clearLostTimer = () => {
      if (lostTimerRef.current === null) return;
      window.clearTimeout(lostTimerRef.current);
      lostTimerRef.current = null;
    };

    if (haStatus === 'connected') {
      clearLostTimer();
      hadConnectionRef.current = true;
      if (lostShownRef.current) {
        lostShownRef.current = false;
        dispatch({ type: 'enqueue', draft: connectionBackDraft(translateRef.current), now: Date.now() });
      }
      return;
    }

    if (!isConnectionLoss(haStatus)) {
      // Disconnected on purpose: nothing to report now or when it comes back.
      clearLostTimer();
      hadConnectionRef.current = false;
      lostShownRef.current = false;
      dispatch({ type: 'dismissGroup', group: CONNECTION_TOAST_GROUP });
      return;
    }

    if (!hadConnectionRef.current || lostShownRef.current || lostTimerRef.current !== null) return;
    // A short drop that heals by itself is not news.
    lostTimerRef.current = window.setTimeout(() => {
      lostTimerRef.current = null;
      // Nobody is looking; the recovery banner tells whoever comes back.
      if (isPageHidden()) return;
      lostShownRef.current = true;
      dispatch({ type: 'enqueue', draft: connectionLostDraft(translateRef.current), now: Date.now() });
    }, CONNECTION_LOST_GRACE_MS);
  }, [haStatus]);

  useEffect(() => () => {
    if (lostTimerRef.current === null) return;
    window.clearTimeout(lostTimerRef.current);
    lostTimerRef.current = null;
  }, []);

  // Toasts other features publish (a house mode's outcome), through the same queue.
  useEffect(() => subscribeToasts((draft) => dispatch({ type: 'enqueue', draft, now: Date.now() })), []);

  const dismiss = useCallback((id: string) => dispatch({ type: 'dismiss', id }), []);
  const visible = useMemo(() => visibleToasts(queue), [queue]);

  return { toasts: visible, dismiss };
}
