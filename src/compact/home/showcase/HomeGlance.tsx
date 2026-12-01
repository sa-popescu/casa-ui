import { useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronRight, ShieldCheck, Thermometer, Users, type LucideIcon } from 'lucide-react';
import { DetailSheet } from '../../../components/compact';
import type { HomeAttentionItem } from '../../../components/homeAttention/homeAttentionEngine';
import type { HaArea } from '../../../services/haAreas';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import type { HomeGroup, HomeView } from '../homeViewModel';
import { isOutdoorArea } from '../outdoorArea';
import { listPeople } from '../peopleModel';

export type GlanceTone = 'neutral' | 'warning' | 'calm';

/**
 * One fact about the house in a card that opens where it is explained: a
 * title, a large value and a line of detail. Also used by the power glance,
 * which the board passes in.
 */
export function GlanceButton({
  icon: Icon,
  title,
  value,
  detail,
  tone = 'neutral',
  multiline = false,
  label,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  value: string;
  detail?: string;
  tone?: GlanceTone;
  // A value that is a sentence rather than a reading: it may take two lines.
  multiline?: boolean;
  // The whole card said at once, when its parts would read badly in a row.
  label?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="cx-glance__item"
      data-tone={tone}
      data-multiline={multiline || undefined}
      onClick={onClick}
      aria-label={label}
    >
      <span className="cx-glance__head">
        <span className="cx-glance__icon" aria-hidden="true">
          <Icon size={16} strokeWidth={2} />
        </span>
        <span className="cx-glance__title">{title}</span>
        <ChevronRight className="cx-glance__chevron" size={16} aria-hidden="true" />
      </span>
      <span className="cx-glance__value">{value}</span>
      {detail ? <span className="cx-glance__detail">{detail}</span> : null}
    </button>
  );
}

type IndoorRoom = { id: string; title: string; areaId: string | null; readings: string };

// The rooms with their own climate readings, gardens and terraces left out.
function indoorRooms(groups: readonly HomeGroup[], areas: readonly HaArea[]): IndoorRoom[] {
  const areaById = new Map(areas.map((area) => [area.area_id, area]));
  return groups
    .filter((group) => group.readings.length > 0 && !isOutdoorArea(group.areaId ? areaById.get(group.areaId) : undefined))
    .map((group) => ({ id: group.id, title: group.title, areaId: group.areaId, readings: group.readings.join(' · ') }));
}

function IndoorSheet({
  open,
  onClose,
  rooms,
  onOpenRoom,
}: {
  open: boolean;
  onClose: () => void;
  rooms: IndoorRoom[];
  onOpenRoom: (areaId: string | null) => void;
}) {
  const { t } = useI18n();
  return (
    <DetailSheet open={open} onClose={onClose} title={t('homeGlance.indoor.sheetTitle')} icon={Thermometer} tone="cool" closeLabel={t('compact.nav.close')}>
      <ul className="cx-detail cx-glance-rooms">
        {rooms.map((room) => (
          <li key={room.id} className="cx-people-item">
            {room.areaId ? (
              <button
                type="button"
                className="cx-people-row"
                onClick={() => {
                  onClose();
                  onOpenRoom(room.areaId);
                }}
                aria-label={`${t('compact.home.openRoom', { name: room.title })}, ${room.readings}`}
              >
                <span className="cx-people-row__label">
                  <span className="cx-people-row__name">{room.title}</span>
                </span>
                <span className="cx-people-row__place">{room.readings}</span>
                <ChevronRight className="cx-people-row__chevron" size={16} aria-hidden="true" />
              </button>
            ) : (
              <div className="cx-people-row">
                <span className="cx-people-row__label">
                  <span className="cx-people-row__name">{room.title}</span>
                </span>
                <span className="cx-people-row__place">{room.readings}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </DetailSheet>
  );
}

/**
 * The glance row: the climate indoors (the average, each room in a sheet),
 * who is home, what needs attention and, when the board knows it, the power
 * the house draws right now, the family's day and today's calendars and lists. Each card opens its page
 * or sheet.
 */
export function HomeGlance({
  view,
  states,
  areas,
  attentionItems,
  power,
  family,
  agenda,
  onOpenPeople,
  onOpenActivity,
  onOpenRoom,
}: {
  view: Pick<HomeView, 'groups' | 'indoor' | 'people'>;
  states: HaEntityStateMap;
  areas: HaArea[];
  attentionItems: HomeAttentionItem[];
  power?: ReactNode;
  // The family's day (HomeFamilyGlance), when the house has that sensor.
  family?: ReactNode;
  // Today's calendars and lists (HomeAgendaGlance), when the house has them.
  agenda?: ReactNode;
  onOpenPeople: () => void;
  onOpenActivity: () => void;
  onOpenRoom: (areaId: string | null) => void;
}) {
  const { t, formatNumber } = useI18n();
  const [indoorOpen, setIndoorOpen] = useState(false);
  const rooms = useMemo(() => indoorRooms(view.groups, areas), [areas, view.groups]);
  const peopleHome = useMemo(
    () => listPeople(states).filter((person) => person.state === 'home').map((person) => person.name),
    [states],
  );

  const indoor = view.indoor;
  const indoorValue = indoor?.temperature ?? indoor?.humidity;
  const indoorDetail = [
    indoor?.temperature ? indoor.humidity : undefined,
    rooms.length > 0 ? t('homeGlance.indoor.rooms', { count: rooms.length }) : undefined,
  ].filter(Boolean).join(' · ');
  const attention = attentionItems.length;
  const firstAttention = attentionItems[0];

  return (
    <div className="cx-glance" role="group" aria-label={t('homeGlance.label')}>
      {indoor && indoorValue ? (
        <GlanceButton
          icon={Thermometer}
          title={t('homeGlance.indoor.title')}
          value={indoorValue}
          detail={indoorDetail || undefined}
          label={t('homeGlance.indoor.open', { value: [indoor.temperature, indoor.humidity].filter(Boolean).join(' · ') })}
          onClick={() => setIndoorOpen(true)}
        />
      ) : null}
      {/* Today's calendar right after the warmth inside, so a phone's strip
          shows it without a swipe. */}
      {agenda}
      {view.people ? (
        <GlanceButton
          icon={Users}
          title={t('homeGlance.people.title')}
          value={t('compact.home.peopleValue', { home: view.people.home, total: view.people.total })}
          detail={peopleHome.length > 0 ? peopleHome.join(', ') : t('homeGlance.people.nobody')}
          onClick={onOpenPeople}
        />
      ) : null}
      <GlanceButton
        icon={attention > 0 ? AlertTriangle : ShieldCheck}
        tone={attention > 0 ? 'warning' : 'calm'}
        title={t('homeGlance.attention.title')}
        value={attention > 0 ? formatNumber(attention) : t('homeGlance.attention.none')}
        detail={firstAttention ? (attention > 1 ? `${firstAttention.title} · +${attention - 1}` : firstAttention.title) : undefined}
        label={firstAttention ? t('homeGlance.attention.open', { count: attention, first: firstAttention.title }) : undefined}
        onClick={onOpenActivity}
      />
      {power}
      {family}
      {rooms.length > 0 ? (
        <IndoorSheet open={indoorOpen} onClose={() => setIndoorOpen(false)} rooms={rooms} onOpenRoom={onOpenRoom} />
      ) : null}
    </div>
  );
}
