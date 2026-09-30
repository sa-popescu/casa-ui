import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityStateMap } from '../../types/ha';
import { CompactAvatar } from '../shell/CompactNavigation';
import { DetailSection, ReadingList, type DetailReading } from '../detail/DetailParts';
import { formatAgo, formatMoment, useDetailClock } from '../detail/detailTime';
import { describePerson, listPeople, type HomePerson } from './peopleModel';
import '../detail/detail.css';

const NO_PEOPLE: HomePerson[] = [];

// "Home", "Away", or the zone Home Assistant placed them in (its own name).
function placeLabel(state: string, t: (key: TranslationKey) => string) {
  if (state === 'home') return t('compact.people.home');
  if (state === 'not_home') return t('compact.people.away');
  if (state === 'unknown' || state === 'unavailable' || !state) return t('compact.people.unknown');
  return state;
}

// One person: where they are and since when, when a tracker last reported,
// the battery of the phone that placed them, and each tracker when there are
// several.
function PersonDetail({
  person,
  states,
  onBack,
  backRef,
}: {
  person: HomePerson;
  states: MockEntityStateMap;
  onBack: () => void;
  backRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t, formatDate, formatNumber, locale } = useI18n();
  const now = useDetailClock();
  const detail = useMemo(() => describePerson(person, states), [person, states]);
  const percent = (value: number) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`;

  const rows: DetailReading[] = [
    { entityId: 'where', label: t('compact.people.where'), value: placeLabel(person.state, t) },
  ];
  if (person.since !== undefined) {
    rows.push({ entityId: 'since', label: t('compact.people.sinceLabel'), value: formatMoment(person.since, now, formatDate) });
  }
  if (detail.lastSeen !== undefined) {
    rows.push({ entityId: 'seen', label: t('compact.people.lastSeen'), value: formatAgo(detail.lastSeen, now, locale) });
  }
  if (detail.battery !== undefined) {
    rows.push({ entityId: 'battery', label: t('compact.people.battery'), value: percent(detail.battery) });
  }
  if (detail.source) {
    rows.push({ entityId: 'source', label: t('compact.people.locatedBy'), value: detail.source.name });
  }

  const trackerRows: DetailReading[] = detail.trackers.length > 1
    ? detail.trackers.map((tracker) => ({
        entityId: tracker.entityId,
        label: tracker.name,
        value: [
          placeLabel(tracker.state, t),
          tracker.lastSeen !== undefined ? formatAgo(tracker.lastSeen, now, locale) : null,
          tracker.battery !== undefined ? percent(tracker.battery) : null,
        ].filter(Boolean).join(' · '),
      }))
    : [];

  return (
    <div className="cx-detail">
      <button ref={backRef} type="button" className="cx-link-button cx-people-back" onClick={onBack}>
        <ChevronLeft size={16} aria-hidden="true" />
        {t('compact.people.back')}
      </button>
      <DetailSection title={t('compact.people.location')}>
        <ReadingList items={rows} />
      </DetailSection>
      {detail.trackers.length === 0 ? (
        <p className="cx-search-hint">{t('compact.people.noTrackers', { name: person.name })}</p>
      ) : null}
      {trackerRows.length > 0 ? (
        <DetailSection title={t('compact.people.devices')}>
          <ReadingList items={trackerRows} />
        </DetailSection>
      ) : null}
    </div>
  );
}

// Who is home and where the others are, from Home Assistant's person entities.
// A row opens that person's detail inside the same sheet.
export function PeopleSheet({ open, onClose, states }: { open: boolean; onClose: () => void; states: MockEntityStateMap }) {
  const { t, formatDate } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const backRef = useRef<HTMLButtonElement | null>(null);
  const returnToRef = useRef<string | null>(null);

  // Home draws again on every Home Assistant update; a closed sheet works
  // nothing out.
  const people = useMemo(() => (open ? listPeople(states) : NO_PEOPLE), [open, states]);
  const selected = selectedId ? people.find((person) => person.entityId === selectedId) : undefined;

  useEffect(() => {
    if (!open) {
      setSelectedId(null);
      returnToRef.current = null;
    }
  }, [open]);

  // Focus follows the view: onto Back when a person opens, onto their row
  // when the list comes back.
  useEffect(() => {
    if (!open) return;
    if (selectedId) {
      backRef.current?.focus();
    } else if (returnToRef.current) {
      rowRefs.current.get(returnToRef.current)?.focus();
      returnToRef.current = null;
    }
  }, [open, selectedId]);

  const sinceText = (person: HomePerson) =>
    person.since !== undefined
      ? t('compact.people.since', { time: formatDate(person.since, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) })
      : null;

  const goBack = () => {
    returnToRef.current = selectedId;
    setSelectedId(null);
  };

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={selected ? selected.name : t('compact.people.title')}
      subtitle={selected ? [placeLabel(selected.state, t), sinceText(selected)].filter(Boolean).join(' · ') : undefined}
      closeLabel={t('compact.nav.close')}
    >
      {selected ? (
        <PersonDetail person={selected} states={states} onBack={goBack} backRef={backRef} />
      ) : people.length === 0 ? (
        <p className="cx-search-hint">{t('compact.people.empty')}</p>
      ) : (
        <ul className="cx-detail-list">
          {people.map((person) => {
            const place = placeLabel(person.state, t);
            const since = sinceText(person);
            return (
              <li key={person.entityId} className="cx-people-item">
                <button
                  ref={(element) => {
                    if (element) rowRefs.current.set(person.entityId, element);
                    else rowRefs.current.delete(person.entityId);
                  }}
                  type="button"
                  className="cx-people-row"
                  onClick={() => setSelectedId(person.entityId)}
                  aria-label={t('compact.home.openDetail', { name: person.name, status: [place, since].filter(Boolean).join(' · ') })}
                >
                  <CompactAvatar name={person.name} avatarUrl={person.picture} />
                  <span className="cx-people-row__label">
                    <span className="cx-people-row__name">{person.name}</span>
                    {since ? <span className="cx-people-row__since">{since}</span> : null}
                  </span>
                  <span className="cx-people-row__place" data-home={person.isHome ? '' : undefined}>{place}</span>
                  <ChevronRight className="cx-people-row__chevron" size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </DetailSheet>
  );
}
