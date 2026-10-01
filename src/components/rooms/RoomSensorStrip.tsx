import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { EntityReading, EntityReadingStatus } from '../../services/roomReadings';
import { formatReadingNumber, parseReadingTimestamp } from '../../services/roomReadings';
import { useI18n } from '../../i18n/I18nProvider';

/**
 * The sensor strip.
 *
 * Sensors in a room are read-only and almost always one number each. As tiles
 * they would spend more than half a phone screen on numbers nobody acts on, so
 * they are rows instead: name and value on one line, two columns on a phone.
 *
 * Two rules the rest of this codebase already keeps, kept here:
 *
 * - **A value is shown only when it was measured.** A row with no reading says
 *   which of the three situations it is in — unavailable, nothing to report, or
 *   still arriving — rather than printing an em dash.
 * - **The unit comes from the entity.** It is rendered next to the number, and
 *   it survives an outage, because "no reading" plus "°C" still tells you what
 *   the row is for.
 *
 * Every row opens the sensor's detail, where its history is, the same way a
 * tile's body does.
 */

export type RoomSensorStripItem = {
  entityId: string;
  /** The label after group-wide disambiguation; may be shorter than the name. */
  label: string;
  /** The friendly name exactly as Home Assistant reports it. */
  fullName: string;
  reading: EntityReading;
};

type RoomSensorStripProps = {
  items: readonly RoomSensorStripItem[];
  rt: RoomsTranslator;
  onOpen: (entityId: string) => void;
  formatNumber?: (value: number) => string;
};

const STATUS_LABEL_KEYS: Record<Exclude<EntityReadingStatus, 'measured'>, 'readingUnavailable' | 'readingNoValue' | 'readingLoading'> = {
  unavailable: 'readingUnavailable',
  noValue: 'readingNoValue',
  loading: 'readingLoading',
};

const STATUS_HINT_KEYS: Record<Exclude<EntityReadingStatus, 'measured'>, 'readingUnavailableHint' | 'readingNoValueHint' | 'readingLoadingHint'> = {
  unavailable: 'readingUnavailableHint',
  noValue: 'readingNoValueHint',
  loading: 'readingLoadingHint',
};

// The reading as one line of text, for the row's accessible name.
function readingText(
  reading: EntityReading,
  rt: RoomsTranslator,
  formatNumber: ((value: number) => string) | undefined,
  formatTimestamp: (timestamp: number) => string,
) {
  if (reading.status !== 'measured') {
    return [rt(STATUS_LABEL_KEYS[reading.status]), reading.unit].filter(Boolean).join(' ');
  }
  if (reading.value !== null) {
    return [formatReadingNumber(reading.value, formatNumber), reading.unit].filter(Boolean).join(' ');
  }
  const timestamp = parseReadingTimestamp(reading.text);
  return timestamp !== null ? formatTimestamp(timestamp) : reading.text ?? '';
}

function ReadingValue({
  reading,
  rt,
  formatNumber,
  formatTimestamp,
}: {
  reading: EntityReading;
  rt: RoomsTranslator;
  formatNumber?: (value: number) => string;
  formatTimestamp: (timestamp: number) => string;
}) {
  if (reading.status !== 'measured') {
    return (
      <span className="flex shrink-0 items-baseline gap-1" title={rt(STATUS_HINT_KEYS[reading.status])}>
        <span className="rounded-full bg-[color:var(--ui-fill-tertiary)] px-1.5 py-0.5 text-[0.6875rem] font-semibold leading-none text-[color:var(--ui-text-secondary)]">
          {rt(STATUS_LABEL_KEYS[reading.status])}
        </span>
        {/* The unit outlives the reading: it says what the row measures, which
            is what tells the reader whether the gap matters. */}
        {reading.unit ? (
          <span className="text-xs text-[color:var(--ui-text-secondary)]">{reading.unit}</span>
        ) : null}
      </span>
    );
  }

  if (reading.value !== null) {
    return (
      <span className="flex shrink-0 items-baseline gap-0.5">
        <span className="text-[0.8125rem] font-semibold tabular-nums leading-tight text-[color:var(--ui-text-primary)]">
          {formatReadingNumber(reading.value, formatNumber)}
        </span>
        {reading.unit ? (
          <span className="text-xs leading-tight text-[color:var(--ui-text-secondary)]">{reading.unit}</span>
        ) : null}
      </span>
    );
  }

  // A timestamp sensor reports ISO 8601, which reads as noise on a strip. It is
  // shown in the reader's locale; the raw value stays in the tooltip.
  const timestamp = parseReadingTimestamp(reading.text);
  return (
    <span
      className="min-w-0 max-w-[60%] truncate text-[0.8125rem] font-semibold leading-tight text-[color:var(--ui-text-primary)]"
      title={reading.text ?? undefined}
    >
      {timestamp !== null ? formatTimestamp(timestamp) : reading.text}
    </span>
  );
}

export function RoomSensorStrip({ items, rt, onOpen, formatNumber }: RoomSensorStripProps) {
  const { formatDate, t } = useI18n();
  if (items.length === 0) return null;
  const formatTimestamp = (timestamp: number) =>
    formatDate(timestamp, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    // Columns follow the section's own width, not the window's: the section is
    // one of three columns on a desktop and a full row on a phone.
    <div className="@container min-w-0">
      <ul
        aria-label={rt('sensorReadings')}
        className="m-0 grid min-w-0 list-none grid-cols-1 gap-x-2 p-0 @[20rem]:grid-cols-2 @3xl:grid-cols-3"
      >
        {items.map((item) => (
          <li key={item.entityId} className="min-w-0">
            <button
              type="button"
              onClick={() => onOpen(item.entityId)}
              // The full name stays in the accessible name whatever the column
              // did to the visible label.
              aria-label={t('compact.home.openDetail', {
                name: item.fullName,
                status: readingText(item.reading, rt, formatNumber, formatTimestamp),
              })}
              className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-[var(--ui-radius-control)] px-2 text-left hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--ui-focus-ring)]"
            >
              <span
                className="line-clamp-2 min-w-0 flex-1 break-words text-[0.8125rem] leading-tight text-[color:var(--ui-text-secondary)]"
                title={item.fullName}
              >
                {item.label}
              </span>
              <ReadingValue reading={item.reading} rt={rt} formatNumber={formatNumber} formatTimestamp={formatTimestamp} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default RoomSensorStrip;
