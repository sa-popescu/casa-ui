import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import type { DeviceCommandStatus } from '../../hooks/useDeviceCommandCoordinator';
import type { HaConnectionStatus } from '../../services/haConnectionState';
import type { MockEntityStateMap } from '../../types/ha';
import { useI18n } from '../../i18n/I18nProvider';
import { TOAST_DURATION_MS, type ToastItem } from './toastQueue';
import { useCommandToasts } from './useCommandToasts';
import './toast.css';

// After a pause (hover, focus, hidden page) a toast keeps at least this long,
// so it does not vanish the moment the pointer leaves it.
const RESUME_FLOOR_MS = 1500;

const TONE_ICON = {
  failure: CircleAlert,
  success: CircleCheck,
  info: Info,
} as const;

type ToastCardProps = {
  toast: ToastItem;
  paused: boolean;
  durationMs: number;
  canOpen: boolean;
  onDismiss: (id: string) => void;
  onOpen: (toast: ToastItem) => void;
};

function ToastCard({ toast, paused, durationMs, canOpen, onDismiss, onOpen }: ToastCardProps) {
  const { t } = useI18n();
  const titleId = useId();
  const remainingRef = useRef(durationMs);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (paused) return undefined;
    const startedAt = Date.now();
    const timeoutId = window.setTimeout(() => onDismissRef.current(toast.id), remainingRef.current);
    return () => {
      window.clearTimeout(timeoutId);
      const left = remainingRef.current - (Date.now() - startedAt);
      remainingRef.current = Math.max(left, RESUME_FLOOR_MS);
    };
  }, [paused, toast.id]);

  const Icon = TONE_ICON[toast.tone];
  const isFailure = toast.tone === 'failure';

  return (
    <div
      className="cx-toast"
      data-tone={toast.tone}
      role={isFailure ? 'alert' : 'status'}
      aria-live={isFailure ? 'assertive' : 'polite'}
      aria-atomic="true"
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onDismiss(toast.id);
      }}
    >
      <span className="cx-toast__icon" aria-hidden="true">
        <Icon size={20} strokeWidth={2} />
      </span>
      <div className="cx-toast__text">
        <span id={titleId} className="cx-toast__title">{toast.title}</span>
        {toast.message ? <span className="cx-toast__message">{toast.message}</span> : null}
      </div>
      <div className="cx-toast__actions">
        {toast.action ? (
          <button
            type="button"
            className="cx-toast__action"
            aria-describedby={titleId}
            onClick={() => {
              toast.action?.run();
              onDismiss(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        ) : null}
        {canOpen ? (
          <button
            type="button"
            className="cx-toast__action"
            aria-describedby={titleId}
            onClick={() => onOpen(toast)}
          >
            {t('toast.action.open')}
          </button>
        ) : null}
        <button
          type="button"
          className="cx-toast__close"
          aria-label={t('toast.close')}
          aria-describedby={titleId}
          onClick={() => onDismiss(toast.id)}
        >
          <X size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export type ToastViewportProps = {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onOpenEntity?: (entityId: string) => void;
  canOpenEntity?: (entityId: string) => boolean;
  durationMs?: number;
};

/**
 * Where the toasts sit: at the bottom, above the phone tab bar and the radio
 * mini player (toast.css). Auto-dismiss pauses while the pointer is over them,
 * while focus is inside and while the page is hidden.
 */
export function ToastViewport({
  toasts,
  onDismiss,
  onOpenEntity,
  canOpenEntity,
  durationMs = TOAST_DURATION_MS,
}: ToastViewportProps) {
  const { t } = useI18n();
  const regionRef = useRef<HTMLElement | null>(null);
  // Where focus was before it entered the toasts, to go back once they are gone.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );

  useEffect(() => {
    const update = () => setPageHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  // A dismissed toast takes its focused button with it; focus moves to the
  // next toast, or back to where it came from.
  const dismissKeepingFocus = useCallback((id: string) => {
    const region = regionRef.current;
    const hadFocus = Boolean(region && document.activeElement && region.contains(document.activeElement));
    onDismiss(id);
    if (!hadFocus) return;
    window.setTimeout(() => {
      const next = regionRef.current?.querySelector<HTMLElement>('.cx-toast__close');
      if (next) {
        next.focus();
        return;
      }
      setFocused(false);
      const previous = returnFocusRef.current;
      returnFocusRef.current = null;
      if (previous?.isConnected) previous.focus();
    }, 0);
  }, [onDismiss]);

  const open = useCallback((toast: ToastItem) => {
    returnFocusRef.current = null;
    onDismiss(toast.id);
    if (toast.entityId) onOpenEntity?.(toast.entityId);
  }, [onDismiss, onOpenEntity]);

  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    const from = event.relatedTarget;
    if (!focused && from instanceof HTMLElement && !regionRef.current?.contains(from)) {
      returnFocusRef.current = from;
    }
    setFocused(true);
  };

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    const to = event.relatedTarget;
    if (to instanceof Node && regionRef.current?.contains(to)) return;
    setFocused(false);
  };

  const paused = hovered || focused || pageHidden;

  return (
    <section
      ref={regionRef}
      className="cx-toasts"
      aria-label={t('toast.region')}
      data-empty={toasts.length === 0 ? '' : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {toasts.map((toast) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          paused={paused}
          durationMs={durationMs}
          canOpen={Boolean(toast.entityId && onOpenEntity && (canOpenEntity?.(toast.entityId) ?? true))}
          onDismiss={dismissKeepingFocus}
          onOpen={open}
        />
      ))}
    </section>
  );
}

function friendlyName(entities: MockEntityStateMap, entityId: string) {
  const name = entities[entityId]?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

export type CommandToastsProps = {
  statuses: Record<string, DeviceCommandStatus>;
  haStatus: HaConnectionStatus;
  entities: MockEntityStateMap;
  onOpenEntity?: (entityId: string) => void;
  canOpenEntity?: (entityId: string) => boolean;
};

/**
 * The compact toasts, rendered once in the shell: failed and unconfirmed
 * commands, a late confirmation that clears a failure, and the connection to
 * Home Assistant going and coming back.
 */
export function CommandToasts({ statuses, haStatus, entities, onOpenEntity, canOpenEntity }: CommandToastsProps) {
  const entitiesRef = useRef(entities);
  entitiesRef.current = entities;
  const resolveName = useCallback((entityId: string) => friendlyName(entitiesRef.current, entityId), []);
  const { toasts, dismiss } = useCommandToasts({ statuses, haStatus, resolveName });

  return (
    <ToastViewport
      toasts={toasts}
      onDismiss={dismiss}
      onOpenEntity={onOpenEntity}
      canOpenEntity={canOpenEntity}
    />
  );
}
