import { useId, useMemo, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { formatDurationQuantity, formatRelativePast } from '../../../utils/stateDuration';

/** The anchor of each section, for the summary's chips. */
export const HEALTH_SECTION_IDS = {
  batteries: 'health-batteries',
  devices: 'health-devices',
  zigbee: 'health-zigbee',
  updates: 'health-updates',
} as const;

export type HealthTone = 'critical' | 'warning' | 'ok' | 'muted';

/** One section of the page: an icon, a title that the summary can jump to, and its content. */
export function HealthCard({
  id,
  icon: Icon,
  title,
  meta,
  action,
  children,
}: {
  id?: string;
  icon: LucideIcon;
  title: string;
  meta?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section id={id} className="cx-health-card" aria-labelledby={headingId}>
      <header className="cx-health-card__header">
        <span className="cx-health-card__icon" aria-hidden="true">
          <Icon size={17} strokeWidth={2} />
        </span>
        <div className="cx-health-card__titles">
          {/* Focusable from the summary's chips, so a keyboard user lands here. */}
          <h2 id={headingId} className="cx-health-card__title" tabIndex={-1} data-health-heading="">
            {title}
          </h2>
          {meta ? <span className="cx-health-card__meta">{meta}</span> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function HealthTag({ tone, children }: { tone?: HealthTone; children: ReactNode }) {
  return (
    <span className="cx-health-tag" data-tone={tone}>
      {children}
    </span>
  );
}

export function HealthNote({ tone, children, action }: { tone?: 'warning'; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="cx-health-note" data-tone={tone} role={tone === 'warning' ? 'status' : undefined}>
      <p>{children}</p>
      {action ? <div className="cx-health-row__actions">{action}</div> : null}
    </div>
  );
}

/** A level on a 0-100 track, e.g. a battery or an LQI scaled to it. */
export function HealthMeter({ percent, tone, label }: { percent: number; tone: HealthTone; label?: string }) {
  const width = `${Math.max(0, Math.min(100, percent))}%`;
  return (
    <span className="cx-health-meter" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="cx-health-meter__fill" data-tone={tone} style={{ width }} />
    </span>
  );
}

/** "Show all (24)" / "Show fewer" under a long list. */
export function ShowMoreButton({
  expanded,
  total,
  onToggle,
  controls,
}: {
  expanded: boolean;
  total: number;
  onToggle: () => void;
  controls: string;
}) {
  const { t } = useI18n();
  return (
    <div className="cx-health-footer">
      <button
        type="button"
        className="cx-health-button cx-health-button--quiet"
        aria-expanded={expanded}
        aria-controls={controls}
        onClick={onToggle}
      >
        {expanded ? t('houseHealth.list.showLess') : t('houseHealth.list.showAll', { count: total })}
      </button>
    </div>
  );
}

/** Ages and durations in the viewer's language, entirely from Intl. */
export function useHealthTime(now: number) {
  const { locale, formatDate } = useI18n();
  return useMemo(
    () => ({
      /** "acum 3 ore", "yesterday". */
      ago: (ms: number) => formatRelativePast(Math.max(0, now - ms), locale),
      /** "3 ore", "2 days". */
      duration: (ms: number) => formatDurationQuantity(Math.max(60_000, now - ms), locale, 'long'),
      /** "30 sept., 11:53". */
      dateTime: (ms: number) =>
        formatDate(ms, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
    }),
    [formatDate, locale, now],
  );
}

/** Moves to a section and puts the keyboard focus on its title. */
export function jumpToHealthSection(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  section.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  section.querySelector<HTMLElement>('[data-health-heading]')?.focus({ preventScroll: true });
}
