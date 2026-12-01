// The pieces the Home Assistant pages share: the line that says why nothing is
// shown, the line that says how an action went, and the small buttons.

import type React from 'react';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaAdminFeedback, HaAdminResource } from './useHaAdmin';

const STATUS_KEYS: Record<Exclude<HaAdminResource<unknown>['status'], 'ready'>, TranslationKey> = {
  loading: 'haSettings.status.loading',
  offline: 'haSettings.status.offline',
  unsupported: 'haSettings.status.unsupported',
  unauthorized: 'haSettings.status.unauthorized',
  error: 'haSettings.status.error',
};

export function HaAdminStatusNotice({ status }: { status: Exclude<HaAdminResource<unknown>['status'], 'ready'> }) {
  const { t } = useI18n();
  return (
    <p
      className="dashboard-content-surface flex items-center gap-2 rounded-xl px-4 py-4 text-sm text-[color:var(--ui-text-secondary)]"
      aria-live="polite"
    >
      {status === 'loading' ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : null}
      {t(STATUS_KEYS[status])}
    </p>
  );
}

export function HaAdminFeedbackLine({ feedback }: { feedback: HaAdminFeedback }) {
  if (!feedback) return null;
  return (
    <p
      role="status"
      className={`mb-3 rounded-xl px-4 py-3 text-sm ${
        feedback.tone === 'ok'
          ? 'bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-primary)]'
          : 'bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-danger)]'
      }`}
    >
      {feedback.text}
    </p>
  );
}

export function HaRefreshButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={t('haSettings.refresh')}
      title={t('haSettings.refresh')}
      className="ui-control flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-50"
    >
      <RefreshCw size={16} aria-hidden="true" className={busy ? 'animate-spin' : ''} />
    </button>
  );
}

export function HaSmallButton({
  children,
  onClick,
  disabled,
  tone = 'default',
  busy = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={`ui-control inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold disabled:opacity-50 ${
        tone === 'danger' ? 'text-[color:var(--ui-danger)]' : ''
      }`}
    >
      {busy ? <LoaderCircle size={13} aria-hidden="true" className="animate-spin" /> : null}
      {children}
    </button>
  );
}

/** A heading row over a page's list, with the refresh button at its end. */
export function HaListHeader({
  text,
  busy,
  onRefresh,
  children,
}: {
  text: string;
  busy: boolean;
  onRefresh: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <p className="min-w-0 flex-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">{text}</p>
      {children}
      <HaRefreshButton busy={busy} onClick={onRefresh} />
    </div>
  );
}

/** Home Assistant's ISO time as the reader's date and time, or nothing. */
export function useHaDateTime() {
  const { formatDate } = useI18n();
  return (value: string | null) => {
    if (!value) return '';
    const time = Date.parse(value);
    return Number.isFinite(time) ? formatDate(time, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  };
}
