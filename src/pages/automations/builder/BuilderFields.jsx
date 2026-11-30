/**
 * The values edited in place under a pill of the builder: the ends of a
 * window of the day and the days of the week of a condition on the clock, a
 * thermostat's target, and the value of a threshold.
 */
import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { temperatureActionLabel } from '../options/entityOptions';
import { lowerFirst } from '../options/entityText';
import { withThresholdValue } from '../options/numericOptions';
import {
  WEEKDAYS,
  normalizeWeekdays,
  weekdayName,
  withScheduleValues,
} from '../options/scheduleConditions';

/**
 * The values of a condition on the clock, edited under its pill: the two ends
 * of a window of the day, or the days of the week it holds on.
 */
export function ScheduleConditionFields({ condition, onChange }) {
  const { t, locale } = useI18n();
  const afterId = React.useId();
  const beforeId = React.useId();
  const update = (patch) => onChange(withScheduleValues(condition, patch, t, locale));

  if (condition.conditionType === 'time') {
    const sameEnds = Boolean(condition.after) && condition.after === condition.before;
    return (
      <div className="cx-builder-schedule">
        <div className="cx-builder-schedule__times">
          <div className="cx-builder-field">
            <label htmlFor={afterId} className="cx-builder-label">{t('automations.builder.timeFrom')}</label>
            <input
              id={afterId}
              type="time"
              value={condition.after ?? ''}
              onChange={(eventInput) => update({ after: eventInput.target.value })}
              className="cx-builder-input"
            />
          </div>
          <div className="cx-builder-field">
            <label htmlFor={beforeId} className="cx-builder-label">{t('automations.builder.timeTo')}</label>
            <input
              id={beforeId}
              type="time"
              value={condition.before ?? ''}
              onChange={(eventInput) => update({ before: eventInput.target.value })}
              className="cx-builder-input"
            />
          </div>
        </div>
        {sameEnds ? (
          <p className="cx-builder-hint" role="alert">{t('automations.builder.timeWindowSame')}</p>
        ) : null}
      </div>
    );
  }

  const days = normalizeWeekdays(condition.weekdays);
  const toggleDay = (day) =>
    update({ weekdays: days.includes(day) ? days.filter((item) => item !== day) : [...days, day] });
  return (
    <div className="cx-builder-schedule">
      <div className="cx-builder-days" role="group" aria-label={t('automations.builder.daysLabel')}>
        {WEEKDAYS.map((day) => (
          <button
            key={day}
            type="button"
            className="cx-builder-day"
            aria-pressed={days.includes(day) ? 'true' : 'false'}
            aria-label={weekdayName(day, locale)}
            onClick={() => toggleDay(day)}
          >
            {weekdayName(day, locale, 'short')}
          </button>
        ))}
      </div>
      {days.length === 0 ? (
        <p className="cx-builder-hint" role="alert">{t('automations.builder.daysRequired')}</p>
      ) : null}
    </div>
  );
}

/** A thermostat's target, edited under the action that sets it. */
export function TemperatureField({ action, onChange }) {
  const { t, locale } = useI18n();
  const inputId = React.useId();
  const value = action.serviceData?.temperature ?? '';
  const setTemperature = (temperature) => {
    const label = temperatureActionLabel(action.entityName ?? '', temperature, t);
    onChange({
      ...action,
      label,
      phrase: lowerFirst(label, locale),
      serviceData: { ...action.serviceData, temperature },
    });
  };
  return (
    <div className="cx-builder-timer">
      <label htmlFor={inputId} className="cx-builder-timer__label">{t('automations.builder.temperatureLabel')}</label>
      <input
        id={inputId}
        type="number"
        min={5}
        max={35}
        step={0.5}
        value={value}
        onChange={(eventInput) => {
          const parsed = Number.parseFloat(eventInput.target.value);
          if (Number.isFinite(parsed)) setTemperature(parsed);
        }}
        // Typed digit by digit, a value passes through numbers out of range
        // ("2" on the way to "21"), so it is brought into range on leaving.
        onBlur={() => {
          const current = Number.parseFloat(String(value));
          setTemperature(Number.isFinite(current) ? Math.min(35, Math.max(5, current)) : 22);
        }}
        className="cx-builder-timer__input"
      />
      <span className="cx-builder-timer__unit" aria-hidden="true">°</span>
    </div>
  );
}

/**
 * The value of a threshold ("above 25 °C"), edited under the trigger or the
 * condition it belongs to. A half-typed number ("-" or "") is held here until
 * it is one, so the field never jumps back while someone types.
 */
export function ThresholdField({ option, kind, onChange }) {
  const { t, locale } = useI18n();
  const inputId = React.useId();
  const value = option.numeric?.value ?? 0;
  const [text, setText] = React.useState(String(value));
  React.useEffect(() => {
    setText((current) => (Number.parseFloat(current) === value ? current : String(value)));
  }, [value]);
  return (
    <div className="cx-builder-timer">
      <label htmlFor={inputId} className="cx-builder-timer__label">
        {option.numeric?.direction === 'below'
          ? t('automations.builder.thresholdBelow')
          : t('automations.builder.thresholdAbove')}
      </label>
      <input
        id={inputId}
        type="number"
        step="any"
        inputMode="decimal"
        value={text}
        onChange={(eventInput) => {
          setText(eventInput.target.value);
          const parsed = Number.parseFloat(eventInput.target.value);
          if (Number.isFinite(parsed)) onChange(withThresholdValue(option, parsed, kind, t, locale));
        }}
        className="cx-builder-timer__input"
      />
      {option.numeric?.unit ? (
        <span className="cx-builder-timer__unit" aria-hidden="true">{option.numeric.unit}</span>
      ) : null}
    </div>
  );
}
