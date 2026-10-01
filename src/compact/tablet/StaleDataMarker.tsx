import { History } from 'lucide-react';
import { useLastKnownHomeStatus } from '../../hooks/useLastKnownHome';
import { useI18n } from '../../i18n/I18nProvider';
import { describeDataAge } from './idleModel';
import { useMinuteClock } from './useMinuteClock';
import './tablet.css';

/** "Data from 5 minutes ago", kept current while it shows. */
export function useStaleDataLabel(dataAt: number | null, active: boolean): string | null {
  const { t, formatDate } = useI18n();
  const now = useMinuteClock(active && dataAt !== null);
  if (!active || dataAt === null) return null;
  const age = describeDataAge(now, dataAt);
  switch (age.unit) {
    case 'now':
      return t('wallTablet.stale.now');
    case 'minutes':
      return t('wallTablet.stale.minutes', { count: age.count });
    case 'hours':
      return t('wallTablet.stale.hours', { count: age.count });
    default:
      return t('wallTablet.stale.days', {
        date: formatDate(age.at, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
      });
  }
}

/** The age line on its own, for the connection banner and the screensaver. */
export function StaleDataLabel() {
  const status = useLastKnownHomeStatus();
  const label = useStaleDataLabel(status.dataAt, status.isStale);
  return label ? <span className="cx-stale-label">{label}</span> : null;
}

/**
 * The marker over the page while it shows states Home Assistant has not
 * confirmed. Hidden while the connection banner is up: that banner then
 * carries the same line.
 */
export function StaleDataMarker({ hidden = false }: { hidden?: boolean }) {
  const { t } = useI18n();
  const status = useLastKnownHomeStatus();
  const label = useStaleDataLabel(status.dataAt, status.isStale && !hidden);
  if (!label) return null;
  return (
    <div className="cx-stale-marker" role="status" data-testid="stale-data-marker">
      <History size={16} aria-hidden="true" />
      <span className="cx-stale-marker__text">
        <span className="cx-stale-marker__age">{label}</span>
        <span className="cx-stale-marker__note">{t('wallTablet.stale.controlsOff')}</span>
      </span>
    </div>
  );
}
