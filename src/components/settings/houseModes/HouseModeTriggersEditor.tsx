import { useId, type ReactNode } from 'react';
import { SegmentedControl, Switch } from '../../compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { HOUSE_MODE_LIMITS, type HouseMode, type HouseModeTriggers } from '../../../services/houseModes';
import { ChipChoice, NumberField } from './HouseModeFields';

function TriggerRow({
  label,
  hint,
  checked,
  onChange,
  children,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="hm-trigger">
      <div className="hm-toggle-row">
        <span className="hm-toggle-row__text">
          <span className="hm-toggle-row__label">{label}</span>
          {hint ? <span className="hm-hint">{hint}</span> : null}
        </span>
        <Switch checked={checked} label={label} onChange={onChange} />
      </div>
      {checked && children ? <div className="hm-trigger__details">{children}</div> : null}
    </div>
  );
}

/**
 * When a mode starts by itself. Every trigger is off until chosen here, and
 * a trigger never runs the mode the house is already in.
 */
export function HouseModeTriggersEditor({
  mode,
  modes,
  hasPersons,
  onChange,
}: {
  mode: HouseMode;
  modes: readonly HouseMode[];
  hasPersons: boolean;
  onChange: (triggers: HouseModeTriggers) => void;
}) {
  const { t } = useI18n();
  const timeId = useId();
  const legendId = useId();
  const { triggers } = mode;
  const set = (patch: Partial<HouseModeTriggers>) => onChange({ ...triggers, ...patch });
  const presenceHint = hasPersons ? undefined : t('houseModes.trigger.noPersons');
  const otherModes = modes.filter((other) => other.id !== mode.id).map((other) => ({ value: other.id, label: other.name }));

  return (
    <section className="hm-section" aria-labelledby={legendId}>
      <h3 id={legendId} className="hm-section__title">{t('houseModes.trigger.title')}</h3>
      <p className="hm-hint">{t('houseModes.trigger.hint')}</p>
      <div className="hm-card">
        <TriggerRow
          label={t('houseModes.trigger.away')}
          hint={presenceHint}
          checked={triggers.away !== null}
          onChange={(checked) => set({ away: checked ? { minutes: 10 } : null })}
        >
          {triggers.away ? (
            <NumberField
              label={t('houseModes.trigger.awayMinutes')}
              value={triggers.away.minutes}
              min={0}
              max={HOUSE_MODE_LIMITS.awayMinutes}
              suffix={t('houseModes.trigger.minutesSuffix')}
              onChange={(minutes) => set({ away: { minutes } })}
            />
          ) : null}
        </TriggerRow>
        <TriggerRow
          label={t('houseModes.trigger.arrive')}
          hint={presenceHint}
          checked={triggers.arrive}
          onChange={(arrive) => set({ arrive })}
        />
        <TriggerRow
          label={t('houseModes.trigger.time')}
          checked={triggers.time !== null}
          onChange={(checked) => set({ time: checked ? '22:00' : null })}
        >
          <div className="hm-field">
            <label htmlFor={timeId} className="hm-label">{t('houseModes.trigger.timeLabel')}</label>
            <input
              id={timeId}
              type="time"
              className="ui-control hm-input hm-input--time"
              value={triggers.time ?? ''}
              onChange={(event) => {
                if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) set({ time: event.target.value });
              }}
            />
          </div>
        </TriggerRow>
        <TriggerRow
          label={t('houseModes.trigger.sun')}
          checked={triggers.sun !== null}
          onChange={(checked) => set({ sun: checked ? { event: 'sunset', offset: 0 } : null })}
        >
          {triggers.sun ? (
            <>
              <SegmentedControl
                label={t('houseModes.trigger.sun')}
                options={[
                  { value: 'sunset', label: t('houseModes.trigger.sunset') },
                  { value: 'sunrise', label: t('houseModes.trigger.sunrise') },
                ]}
                value={triggers.sun.event}
                onChange={(event) => set({ sun: { event, offset: triggers.sun?.offset ?? 0 } })}
              />
              <NumberField
                label={t('houseModes.trigger.offset')}
                value={triggers.sun.offset}
                min={-HOUSE_MODE_LIMITS.sunOffset}
                max={HOUSE_MODE_LIMITS.sunOffset}
                suffix={t('houseModes.trigger.minutesSuffix')}
                onChange={(offset) => set({ sun: { event: triggers.sun?.event ?? 'sunset', offset } })}
              />
              <p className="hm-hint">{t('houseModes.trigger.offsetHint')}</p>
            </>
          ) : null}
        </TriggerRow>
      </div>
      {otherModes.length > 0 ? (
        <>
          <ChipChoice
            label={t('houseModes.trigger.fromModes')}
            options={otherModes}
            selected={triggers.from_modes}
            onToggle={(modeId) =>
              set({
                from_modes: triggers.from_modes.includes(modeId)
                  ? triggers.from_modes.filter((id) => id !== modeId)
                  : [...triggers.from_modes, modeId],
              })
            }
          />
          <p className="hm-hint">{t('houseModes.trigger.fromModesHint')}</p>
        </>
      ) : null}
    </section>
  );
}
