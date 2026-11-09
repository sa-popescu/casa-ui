// The Profile's activity and movements: the last position, the number of the
// person's devices and the last update, then the twelve most recent moves.

import { Clock3, MapPin } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import type { ProfileMovementMapPoint, ProfileMovementTimelineEntry } from '../../profileModels';
import { ProfileGroup } from '../parts/ProfileGroup';
import { ProfileRow } from '../parts/ProfileRow';

export function ProfileActivityView({
  movementTimeline,
  movementPoints,
  movementUpdatedLabel,
  userOwnedDeviceCount,
}: {
  movementTimeline: ProfileMovementTimelineEntry[];
  movementPoints: ProfileMovementMapPoint[];
  movementUpdatedLabel?: string;
  userOwnedDeviceCount: number;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-7">
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="dashboard-content-surface rounded-xl p-4">
          <p className="text-xs text-[color:var(--ui-text-secondary)]">{t('profile.activity.lastPosition')}</p>
          <p className="mt-1 truncate font-semibold">{movementPoints[0]?.zoneLabel || movementPoints[0]?.label || t('profile.status.unavailable')}</p>
        </div>
        <div className="dashboard-content-surface rounded-xl p-4">
          <p className="text-xs text-[color:var(--ui-text-secondary)]">{t('profile.activity.devices')}</p>
          <p className="mt-1 font-semibold">{userOwnedDeviceCount}</p>
        </div>
        <div className="dashboard-content-surface rounded-xl p-4">
          <p className="text-xs text-[color:var(--ui-text-secondary)]">{t('profile.activity.updated')}</p>
          <p className="mt-1 truncate font-semibold">{movementUpdatedLabel || t('profile.activity.noRecentData')}</p>
        </div>
      </section>

      <ProfileGroup title={t('profile.activity.history')}>
        {movementTimeline.length > 0 ? (
          movementTimeline.slice(0, 12).map((entry) => (
            <ProfileRow
              key={entry.id}
              icon={entry.isCurrent ? MapPin : Clock3}
              title={entry.title}
              subtitle={entry.subtitle || entry.timestampLabel}
              value={entry.timestampLabel}
              tone={entry.isCurrent ? 'success' : 'default'}
            />
          ))
        ) : (
          <div className="px-5 py-10 text-center">
            <MapPin size={24} className="mx-auto text-[color:var(--ui-text-tertiary)]" />
            <p className="mt-3 text-sm font-semibold">{t('profile.activity.emptyTitle')}</p>
            <p className="mt-1 text-xs text-[color:var(--ui-text-secondary)]">
              {t('profile.activity.emptySubtitle')}
            </p>
          </div>
        )}
      </ProfileGroup>
    </div>
  );
}
