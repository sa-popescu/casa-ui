import { useMemo } from 'react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { MockEntityStateMap } from '../../types/ha';
import { CompactAvatar } from '../shell/CompactNavigation';
import '../detail/detail.css';

type Person = {
  entityId: string;
  name: string;
  picture?: string;
  place: string;
  isHome: boolean;
  since?: number;
};

function readSince(value: unknown): number | undefined {
  const time = typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(time) ? time : undefined;
}

// Who is home and where the others are, from Home Assistant's person entities.
// A person with no tracker and no state (the system user) is left out.
export function PeopleSheet({ open, onClose, states }: { open: boolean; onClose: () => void; states: MockEntityStateMap }) {
  const { t, formatDate } = useI18n();

  const people = useMemo<Person[]>(() => {
    const list = Object.entries(states)
      .filter(([entityId]) => entityId.startsWith('person.'))
      .map(([entityId, entity]) => {
        const attributes = entity.rawAttributes ?? {};
        const trackers = Array.isArray(attributes.device_trackers) ? attributes.device_trackers : [];
        const state = entity.state;
        const place =
          state === 'home'
            ? t('compact.people.home')
            : state === 'not_home'
              ? t('compact.people.away')
              : state === 'unknown' || state === 'unavailable'
                ? t('compact.people.unknown')
                : state;
        return {
          entityId,
          name: typeof attributes.friendly_name === 'string' ? attributes.friendly_name : entityId.slice('person.'.length),
          picture: typeof attributes.entity_picture === 'string' ? attributes.entity_picture : undefined,
          place,
          isHome: state === 'home',
          since: readSince(attributes.__last_changed),
          hidden: trackers.length === 0 && (state === 'unknown' || state === 'unavailable'),
        };
      })
      .filter((person) => !person.hidden);
    return list.sort((first, second) => Number(second.isHome) - Number(first.isHome) || first.name.localeCompare(second.name));
  }, [states, t]);

  return (
    <DetailSheet open={open} onClose={onClose} title={t('compact.people.title')} closeLabel={t('compact.nav.close')}>
      {people.length === 0 ? (
        <p className="cx-search-hint">{t('compact.people.empty')}</p>
      ) : (
        <ul className="cx-detail-list">
          {people.map((person) => (
            <li key={person.entityId} className="cx-detail-list__row cx-people-row">
              <CompactAvatar name={person.name} avatarUrl={person.picture} />
              <span className="cx-detail-list__label">
                <span className="cx-people-row__name">{person.name}</span>
                {person.since ? (
                  <span className="cx-people-row__since">
                    {t('compact.people.since', { time: formatDate(person.since, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) })}
                  </span>
                ) : null}
              </span>
              <span className="cx-people-row__place" data-home={person.isHome ? '' : undefined}>{person.place}</span>
            </li>
          ))}
        </ul>
      )}
    </DetailSheet>
  );
}
