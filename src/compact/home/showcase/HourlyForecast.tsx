import { memo, useId, useMemo, useRef, type KeyboardEvent } from 'react';
import { Droplet } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { MockEntityState, MockEntityStateMap, MockWeatherForecastEntry } from '../../../types/ha';
import type { TemperatureUnit } from '../../detail/weatherModel';
import { useMinuteClock } from '../../tablet/useMinuteClock';
import { weatherConditionKey } from '../weatherCondition';
import { AnimatedWeatherIcon } from './AnimatedWeatherIcon';
import { hourlySlots, HOURLY_SLOTS } from './heroWeatherModel';

const HOUR_MS = 60 * 60 * 1000;
// Below this a chance of rain is noise: the slot keeps its line empty.
const RAIN_SHOWN_FROM = 10;

/**
 * The next hours under the hero: time, condition, temperature and the chance
 * of rain, in a strip that scrolls sideways. The strip takes focus, and the
 * arrow keys, Page Up/Down, Home and End move through it.
 */
export const HourlyForecast = memo(function HourlyForecast({
  hourly,
  sun,
  entity,
  unit,
}: {
  hourly: MockWeatherForecastEntry[] | null;
  // Only sun.sun, for which hours are night.
  sun: MockEntityState | undefined;
  entity: MockEntityState | undefined;
  unit?: TemperatureUnit;
}) {
  const { t, formatDate, formatNumber } = useI18n();
  const titleId = useId();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  // The strip moves on with the hour; the minute clock is only its trigger.
  const hour = Math.floor(useMinuteClock() / HOUR_MS);
  const slots = useMemo(() => {
    const states: MockEntityStateMap = sun ? { 'sun.sun': sun } : {};
    // Half past the hour: the hour under way is still "now".
    return hourlySlots({ hourly, states, unit, entity, now: new Date(hour * HOUR_MS + HOUR_MS / 2), limit: HOURLY_SLOTS });
  }, [entity, hour, hourly, sun, unit]);

  if (slots.length === 0) return null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // A slot's width; 64 px (3.5rem and the gap) until it has been laid out.
    const measured = scroller.querySelector('li')?.getBoundingClientRect().width ?? 0;
    const slotWidth = measured > 0 ? measured : 64;
    const page = Math.max(slotWidth, scroller.clientWidth - slotWidth);
    const moves: Record<string, number> = {
      ArrowRight: slotWidth * 2,
      ArrowLeft: -slotWidth * 2,
      PageDown: page,
      PageUp: -page,
    };
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      scroller.scrollTo({ left: event.key === 'Home' ? 0 : scroller.scrollWidth });
      return;
    }
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    scroller.scrollBy({ left: move });
  };

  return (
    <div className="cx-hourly">
      <h3 id={titleId} className="cx-hourly__title">
        {t('homeForecast.title')}
      </h3>
      <div
        ref={scrollerRef}
        className="cx-hourly__scroller"
        role="region"
        aria-labelledby={titleId}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        <ol className="cx-hourly__list">
          {slots.map((slot) => {
            const conditionKey = weatherConditionKey(slot.condition);
            const rain = slot.rainChance !== undefined && slot.rainChance >= RAIN_SHOWN_FROM ? Math.round(slot.rainChance) : null;
            return (
              <li key={slot.key} className="cx-hourly__slot" data-now={slot.isNow || undefined}>
                <span className="cx-hourly__time">
                  {slot.isNow || !slot.time
                    ? t('homeForecast.now')
                    : formatDate(slot.time, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
                </span>
                <AnimatedWeatherIcon condition={slot.condition} night={slot.night} size={30} animated={false} />
                {conditionKey ? <span className="sr-only">{t(conditionKey)}</span> : null}
                <span className="cx-hourly__temp">
                  {slot.temperature !== undefined ? `${formatNumber(Math.round(slot.temperature))}°` : '–'}
                </span>
                <span className="cx-hourly__rain" data-empty={rain === null || undefined}>
                  {rain !== null ? (
                    <>
                      <Droplet size={11} strokeWidth={2.25} aria-hidden="true" />
                      <span className="sr-only">{t('detail.weather.rainChance')}</span>
                      {`${formatNumber(rain)}%`}
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
});
