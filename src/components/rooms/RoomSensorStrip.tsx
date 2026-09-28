import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { EntityReading, EntityReadingStatus } from '../../services/roomReadings';
import { formatReadingNumber, parseReadingTimestamp } from '../../services/roomReadings';
import { useI18n } from '../../i18n/I18nProvider';

/**
 * The sensor strip.
 *
 * Sensors in a room are read-only and almost always one number each. Rendered
 * as a grid of tiles they cost two grid rows apiece — 112px for a single
 * figure — so a room with eight of them spends more than half a phone screen on
 * numbers nobody can act on, and the page silently truncates the list to three
 * rather than admit it.
 *
 * This replaces the tiles with rows: name, value, unit, on one line, in two
 * columns on a phone. Eight sensors then cost roughly what two tiles cost
 * before, and all eight are shown instead of three.
 *
 * Two rules the rest of this codebase already keeps, kept here:
 *
 * - **A value is shown only when it was measured.** A row with no reading says
 *   which of the three situations it is in — unavailable, nothing to report, or
 *   still arriving — rather than printing an em dash and leaving the reader to
 *   guess. The bare em dash is what made these tiles worse than useless.
 * - **The unit comes from the entity.** It is rendered next to the number, and
 *   it survives an outage, because "no reading" plus "°C" still tells you what
 *   the row is for.
 *
 * A row whose entity declares a `state_class` is recorded into long-term
 * statistics by Home Assistant, so it has a history worth opening; that row
 * alone gets an expander, and expanding it renders the full sensor card in
 * place. Rows without one are not offered an expander, because there is nothing
 * behind it.
 */

export type RoomSensorStripItem = {
  entityId: string;
  /** The label after group-wide disambiguation; may be shorter than the name. */
  label: string;
  /** The friendly name exactly as Home Assistant reports it. */
  fullName: string;
  reading: EntityReading;
  /** True only when the entity declares a `state_class`. */
  canExpand: boolean;
};

type RoomSensorStripProps = {
  items: readonly RoomSensorStripItem[];
  rt: RoomsTranslator;
  expandedEntityId: string | null;
  onToggleExpanded: (entityId: string) => void;
  /** Renders the full sensor card for an expanded row. */
  renderExpanded: (entityId: string) => React.ReactNode;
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

function ReadingValue({
  reading,
  rt,
  formatNumber,
}: {
  reading: EntityReading;
  rt: RoomsTranslator;
  formatNumber?: (value: number) => string;
}) {
  const { formatDate } = useI18n();
  if (reading.status !== 'measured') {
    const label = rt(STATUS_LABEL_KEYS[reading.status]);
    const hint = rt(STATUS_HINT_KEYS[reading.status]);
    return (
      <span className="flex shrink-0 items-baseline gap-1" title={hint}>
        <span
          className="rounded-full bg-[color:var(--ui-fill-tertiary)] px-1.5 py-[0.09rem] text-[9px] font-semibold uppercase leading-[1.35] tracking-[0.08em] text-[color:var(--ui-text-tertiary)]"
          aria-label={hint}
        >
          {label}
        </span>
        {/* The unit outlives the reading: it says what the row measures, which
            is what tells the reader whether the gap matters. */}
        {reading.unit ? (
          <span className="text-[10px] font-medium text-[color:var(--ui-text-tertiary)]">{reading.unit}</span>
        ) : null}
      </span>
    );
  }

  if (reading.value !== null) {
    return (
      <span className="flex shrink-0 items-baseline gap-0.5">
        <span className="text-[11.5px] font-semibold tabular-nums leading-tight tracking-tight text-[color:var(--ui-text-primary)]">
          {formatReadingNumber(reading.value, formatNumber)}
        </span>
        {reading.unit ? (
          <span className="text-[10px] font-medium leading-tight text-[color:var(--ui-text-tertiary)]">
            {reading.unit}
          </span>
        ) : null}
      </span>
    );
  }

  // A timestamp sensor reports ISO 8601, which reads as noise on a strip. It is
  // shown in the reader's locale; the raw value stays in the tooltip.
  const timestamp = parseReadingTimestamp(reading.text);
  const displayText =
    timestamp !== null
      ? formatDate(timestamp, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      : reading.text;

  return (
    <span
      className="min-w-0 max-w-[60%] truncate text-[11.5px] font-semibold leading-tight text-[color:var(--ui-text-primary)]"
      title={reading.text ?? undefined}
    >
      {displayText}
    </span>
  );
}

export function RoomSensorStrip({
  items,
  rt,
  expandedEntityId,
  onToggleExpanded,
  renderExpanded,
  formatNumber,
}: RoomSensorStripProps) {
  if (items.length === 0) return null;

  return (
    // Columns follow the section's own width, not the window's: the section is
    // one of three columns on a tablet and a full row on a phone.
    <div className="@container min-w-0">
    <div
      role="list"
      aria-label={rt('sensorReadings')}
      className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-0.5 @lg:grid-cols-3 @3xl:grid-cols-4"
    >
      {items.map((item) => {
        const isExpanded = expandedEntityId === item.entityId;
        const rowContent = (
          <>
            <span
              className="line-clamp-2 min-w-0 flex-1 break-words text-left text-[11px] font-medium leading-tight text-[color:var(--ui-text-secondary)]"
              title={item.fullName}
            >
              {item.label}
            </span>
            <ReadingValue reading={item.reading} rt={rt} formatNumber={formatNumber} />
          </>
        );

        return (
          <React.Fragment key={item.entityId}>
            <div role="listitem" className="min-w-0">
              {item.canExpand ? (
                <button
                  type="button"
                  onClick={() => onToggleExpanded(item.entityId)}
                  aria-expanded={isExpanded}
                  // The full name stays in the accessible name whatever the
                  // column did to the visible label.
                  aria-label={rt(isExpanded ? 'collapseReading' : 'expandReading', { name: item.fullName })}
                  className="flex min-h-[1.7rem] w-full min-w-0 items-baseline gap-1.5 rounded-[0.6rem] px-1.5 py-1 text-left transition-colors duration-200 hover:bg-[color:var(--ui-fill-tertiary)] active:scale-[0.99]"
                >
                  {rowContent}
                  <ChevronDown
                    size={11}
                    aria-hidden="true"
                    className={`shrink-0 self-center text-[color:var(--ui-text-tertiary)] transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                  />
                </button>
              ) : (
                <div className="flex min-h-[1.7rem] w-full min-w-0 items-baseline gap-1.5 px-1.5 py-1">
                  {rowContent}
                </div>
              )}
            </div>
            {isExpanded ? (
              <div className="col-span-full mb-1 mt-1 min-w-0" style={{ height: 168 }}>
                {renderExpanded(item.entityId)}
              </div>
            ) : null}
          </React.Fragment>
        );
      })}
    </div>
    </div>
  );
}

export default RoomSensorStrip;
