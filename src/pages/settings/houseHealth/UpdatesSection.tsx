import { useId, useState } from 'react';
import { DownloadCloud } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { UpdateRow } from './model/availableUpdates';
import { HEALTH_SECTION_IDS, HealthCard, HealthNote, HealthTag, ShowMoreButton } from './HouseHealthParts';

const COLLAPSED_ROWS = 6;

/**
 * What can be updated, readable by everyone. Installing stays in the Updates
 * window behind manage_system_maintenance: Home Assistant would accept
 * update.install from any signed-in user.
 */
export function UpdatesSection({
  updates,
  canManage,
  onOpenUpdates,
}: {
  updates: UpdateRow[];
  canManage: boolean;
  onOpenUpdates: () => void;
}) {
  const { t } = useI18n();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? updates : updates.slice(0, COLLAPSED_ROWS);

  return (
    <HealthCard
      id={HEALTH_SECTION_IDS.updates}
      icon={DownloadCloud}
      title={t('houseHealth.updates.title')}
      meta={updates.length > 0 ? t('houseHealth.chip.updates', { count: updates.length }) : undefined}
    >
      {updates.length === 0 ? (
        <HealthNote>{t('houseHealth.updates.empty')}</HealthNote>
      ) : (
        <>
          <ul id={listId} className="cx-health-list">
            {visible.map((update) => (
              <li key={update.entityId} className="cx-health-row">
                <div className="cx-health-row__body">
                  <p className="cx-health-row__title">{update.title}</p>
                  {update.installed && update.latest ? (
                    <p className="cx-health-row__meta">
                      {t('houseHealth.updates.version', { installed: update.installed, latest: update.latest })}
                    </p>
                  ) : null}
                  {update.inProgress ? (
                    <div className="cx-health-row__tags">
                      <HealthTag tone="warning">{t('houseHealth.updates.installing')}</HealthTag>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          {updates.length > COLLAPSED_ROWS ? (
            <ShowMoreButton expanded={expanded} total={updates.length} controls={listId} onToggle={() => setExpanded((value) => !value)} />
          ) : null}
          <div className="cx-health-footer">
            {canManage ? (
              <button type="button" className="cx-health-button" onClick={onOpenUpdates}>
                {t('houseHealth.updates.open')}
              </button>
            ) : (
              <span>{t('houseHealth.updates.adminOnly')}</span>
            )}
          </div>
        </>
      )}
    </HealthCard>
  );
}
