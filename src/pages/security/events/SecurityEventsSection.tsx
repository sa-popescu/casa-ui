/**
 * The Events section of the Security page.
 */
import { useState, type ReactNode } from 'react';
import type { SecurityEventsStatus } from '../../../hooks/useSecurityEvents';
import { useI18n } from '../../../i18n/I18nProvider';
import type { SecurityEventRow } from '../../../services/securityEvents';
import { cn } from '../../../utils/cn';
import { SENSOR_TONE_CLASSES } from '../sensors/sensorPresentation';
import { SECURITY_EVENTS_PREVIEW_ROWS, formatEventTime, resolveEventRowIcon } from './securityEventPresentation';

/**
 * What the alarm, the locks and the visible sensors did in the last day, from
 * Home Assistant's logbook. It is the same on every device and after a reload.
 */
export function SecurityEventsSection({ status, rows, haConnected, canLoad, headerAction }: {
  status: SecurityEventsStatus;
  rows: SecurityEventRow[];
  haConnected: boolean;
  canLoad: boolean;
  headerAction?: ReactNode;
}) {
  const { locale, t } = useI18n();
  const [showAll, setShowAll] = useState(false);
  const visibleRows = showAll ? rows : rows.slice(0, SECURITY_EVENTS_PREVIEW_ROWS);
  const hiddenCount = rows.length - visibleRows.length;
  let message = '';
  if (!haConnected) message = t('security.events.offline');
  else if (!canLoad || status === 'unavailable') message = t('security.events.unavailable');
  else if (status === 'loading' || status === 'idle') message = t('security.events.loading');
  else if (rows.length === 0) message = t('security.events.empty');
  return (
    <section className="dashboard-content-surface rounded-xl p-4 sm:p-6" aria-labelledby="security-events-title">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="security-events-title" className="text-xl font-semibold text-[color:var(--ui-text-primary)]">{t('security.events.title')}</h3>
          <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">{t('security.events.subtitle')}</p>
        </div>
        {headerAction}
      </div>
      {message ? (
        <p
          className="mt-4 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-4 py-4 text-center text-sm text-[color:var(--ui-text-secondary)]"
          role="status"
        >
          {message}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {visibleRows.map((row) => {
            const Icon = resolveEventRowIcon(row);
            const toneClasses = SENSOR_TONE_CLASSES[row.tone] ?? SENSOR_TONE_CLASSES.neutral;
            return (
              <li key={row.id} className="flex items-center gap-3 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 py-2">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-fill-tertiary)]">
                  <Icon className="h-4 w-4 text-[color:var(--ui-text-secondary)]" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]" title={row.name}>{row.name}</p>
                  <p className="truncate text-xs text-[color:var(--ui-text-secondary)]">
                    <time dateTime={new Date(row.timestampMs).toISOString()}>{formatEventTime(row.timestampMs, locale)}</time>
                    {row.actorName ? ` · ${t('security.events.by', { name: row.actorName })}` : ''}
                  </p>
                </div>
                <span className={cn('inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold', toneClasses.pill)}>
                  {t(row.labelKey)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {!message && (hiddenCount > 0 || showAll) ? (
        <button
          type="button"
          onClick={() => setShowAll((current) => !current)}
          aria-expanded={showAll}
          className="mt-3 inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[color:var(--ui-accent-text)] hover:bg-[color:var(--ui-fill-tertiary)]"
        >
          {showAll ? t('security.events.showLess') : t('security.events.showAll', { count: rows.length })}
        </button>
      ) : null}
    </section>
  );
}
