import { useMemo, useState } from 'react';
import { Unlink } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MediaGroupAction, MediaGroupingOptions } from '../../pages/media/surface/mediaGroupingOptions';
import { DetailSection } from './DetailParts';

type MediaGroupSectionProps = {
  grouping: MediaGroupingOptions;
  // Resolves false when Home Assistant refused; the command toast says so.
  onGroup: (action: MediaGroupAction) => Promise<boolean> | void;
};

// Speaker groups, only for players that declared the feature: while music
// plays it can move to another room or be heard there too, and a grouped
// player can leave its group.
export function MediaGroupSection({ grouping, onGroup }: MediaGroupSectionProps) {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  const listFormat = useMemo(() => new Intl.ListFormat(locale, { type: 'conjunction' }), [locale]);

  if (!grouping.isPlaying && !grouping.isGrouped) return null;

  // Moving is a join and then a leave; one tap at a time.
  const send = async (action: MediaGroupAction) => {
    setPending(true);
    try {
      await onGroup(action);
    } finally {
      setPending(false);
    }
  };

  return (
    <DetailSection title={t('media.group.title')}>
      {grouping.isGrouped ? (
        <p className="cx-media-group__note">
          {grouping.groupedWith.length > 0
            ? t('media.group.with', { names: listFormat.format(grouping.groupedWith) })
            : t('media.group.grouped')}
        </p>
      ) : null}

      {grouping.targets.length > 0 ? (
        <ul className="cx-detail-list" aria-label={t('media.group.title')}>
          {grouping.targets.map((target) => (
            <li key={target.groupId} className="cx-media-group__row">
              <span className="cx-media-group__name">
                <span className="cx-media-group__title">{target.name}</span>
                {target.areaName ? <span className="cx-media-group__area">{target.areaName}</span> : null}
              </span>
              <span className="cx-media-group__actions">
                <button
                  type="button"
                  className="cx-secondary-button"
                  disabled={pending}
                  aria-label={t('media.group.moveTo', { name: target.name })}
                  onClick={() => void send({ kind: 'move', source: grouping.source, target: target.entityId })}
                >
                  {t('media.group.move')}
                </button>
                <button
                  type="button"
                  className="cx-secondary-button"
                  disabled={pending}
                  aria-label={t('media.group.addTo', { name: target.name })}
                  onClick={() => void send({ kind: 'add', source: grouping.source, target: target.entityId })}
                >
                  {t('media.group.add')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : grouping.isPlaying && !grouping.isGrouped ? (
        <p className="cx-media-group__note">{t('media.group.none')}</p>
      ) : null}

      {grouping.isGrouped ? (
        <button
          type="button"
          className="cx-secondary-button cx-media-group__leave"
          disabled={pending}
          onClick={() => void send({ kind: 'leave', source: grouping.source })}
        >
          <Unlink size={16} aria-hidden="true" />
          {t('media.group.leave')}
        </button>
      ) : null}
    </DetailSection>
  );
}
