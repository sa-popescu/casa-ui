import { useMemo } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { DetailSection } from './DetailParts';
import { formatAgo, formatMoment, useDetailClock } from './detailTime';
import { LogList, LogNote, type LogRow } from './SecurityParts';
import { activityLook, pluralForm, type DetailActivity } from './securityActivityModel';

const HOUR_MS = 60 * 60 * 1000;

const EMPTY_KEYS: Record<'one' | 'few' | 'other', TranslationKey> = {
  one: 'detail.activity.empty.one',
  few: 'detail.activity.empty.few',
  other: 'detail.activity.empty.other',
};

// Within the hour "5 minutes ago" says more than a clock time; older, the
// time (and the day, when it was not today).
export function useMomentLabel() {
  const { locale, formatDate } = useI18n();
  const now = useDetailClock();
  return (timestampMs: number) =>
    now - timestampMs < HOUR_MS ? formatAgo(timestampMs, now, locale) : formatMoment(timestampMs, now, formatDate);
}

// The last changes of a lock or an alarm panel: what, who and when.
export function SecurityActivity({ activity }: { activity: DetailActivity }) {
  const { t, locale } = useI18n();
  const moment = useMomentLabel();
  const rules = useMemo(() => new Intl.PluralRules(locale), [locale]);
  const title = t('detail.activity.title');

  const rows: LogRow[] = activity.entries.map((entry) => {
    const look = activityLook(entry.verbKey);
    const time = moment(entry.timestampMs);
    return {
      id: entry.id,
      icon: look.icon,
      title: t(look.labelKey),
      meta: entry.actor ? t('detail.activity.byWhom', { name: entry.actor, time }) : time,
    };
  });

  let note: string | null = null;
  if (rows.length === 0) {
    if (activity.status === 'loading' || activity.status === 'idle') note = t('detail.activity.loading');
    else if (activity.status === 'unavailable') note = t('detail.activity.failed');
    else if (activity.status === 'offline') note = t('detail.activity.offline');
    else note = t(EMPTY_KEYS[pluralForm(rules, activity.hours)], { count: activity.hours });
  }

  return (
    <DetailSection title={title}>
      {note ? <LogNote>{note}</LogNote> : <LogList rows={rows} label={title} />}
    </DetailSection>
  );
}
