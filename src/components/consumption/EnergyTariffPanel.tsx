import React from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { EnergyTariffSaveOutcome } from '../../hooks/useEnergyTariff';
import {
  draftFromTariff,
  tariffFromDraft,
  type EnergyTariff,
  type EnergyTariffDraft,
  type EnergyTariffDraftError,
  type EnergyTariffDraftErrors,
} from '../../services/energyTariff';
import { formatClockHour, formatMoney, formatUnitPrice } from './energyFormat';

const ERROR_KEYS: Record<EnergyTariffDraftError, TranslationKey> = {
  required: 'consumption.energy.tariff.error.required',
  invalid: 'consumption.energy.tariff.error.invalid',
  same_hours: 'consumption.energy.tariff.error.sameHours',
};

const OUTCOME_KEYS: Record<Exclude<EnergyTariffSaveOutcome, 'saved'>, TranslationKey> = {
  conflict: 'consumption.energy.tariff.conflict',
  unauthorized: 'consumption.energy.tariff.unauthorized',
  offline: 'consumption.energy.tariff.failed',
  error: 'consumption.energy.tariff.failed',
};

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

type Props = {
  tariff: EnergyTariff | null;
  canConfigure: boolean;
  onSave: (tariff: EnergyTariff | null) => Promise<EnergyTariffSaveOutcome>;
  /** Changes when the Cost figure's "Set the tariff" is pressed. */
  openRequest: number;
};

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: EnergyTariffDraftError;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="cx-energy-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="cx-energy-field__error">
          {t(ERROR_KEYS[error])}
        </p>
      ) : null}
    </div>
  );
}

function TariffSummary({ tariff }: { tariff: EnergyTariff }) {
  const { t, formatNumber, formatDate } = useI18n();
  return (
    <ul className="cx-energy-tariff__summary">
      <li>
        {tariff.night
          ? t('consumption.energy.tariff.dayNight', {
              day: formatUnitPrice(formatNumber, tariff.dayPrice),
              night: formatUnitPrice(formatNumber, tariff.night.price),
              start: formatClockHour(formatDate, tariff.night.startHour),
              end: formatClockHour(formatDate, tariff.night.endHour),
            })
          : t('consumption.energy.tariff.flat', { price: formatUnitPrice(formatNumber, tariff.dayPrice) })}
      </li>
      {tariff.monthlyFee !== null ? (
        <li>{t('consumption.energy.tariff.fee', { fee: formatMoney(formatNumber, tariff.monthlyFee) })}</li>
      ) : null}
    </ul>
  );
}

/** The household's tariff: read by everyone, edited by an administrator. */
export function EnergyTariffPanel({ tariff, canConfigure, onSave, openRequest }: Props) {
  const { t, formatDate } = useI18n();
  const idPrefix = React.useId();
  const [draft, setDraft] = React.useState<EnergyTariffDraft | null>(null);
  const [errors, setErrors] = React.useState<EnergyTariffDraftErrors>({});
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<TranslationKey | null>(null);
  const sectionRef = React.useRef<HTMLElement | null>(null);

  const open = React.useCallback(() => {
    setDraft(draftFromTariff(tariff));
    setErrors({});
    setMessage(null);
  }, [tariff]);

  React.useEffect(() => {
    if (openRequest === 0 || !canConfigure) return;
    open();
    sectionRef.current?.scrollIntoView?.({ block: 'nearest' });
    // Only a new request opens the editor, not a tariff that changed meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  const update = (patch: Partial<EnergyTariffDraft>) => setDraft((current) => (current ? { ...current, ...patch } : current));

  const submit = async (next: EnergyTariff | null) => {
    setSaving(true);
    setMessage(null);
    const outcome = await onSave(next);
    setSaving(false);
    if (outcome === 'saved') {
      setDraft(null);
      setMessage(next ? 'consumption.energy.tariff.saved' : 'consumption.energy.tariff.removed');
    } else {
      setMessage(OUTCOME_KEYS[outcome]);
    }
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const result = tariffFromDraft(draft);
    setErrors(result.errors ?? {});
    if (result.tariff) void submit(result.tariff);
  };

  const inputProps = (field: keyof EnergyTariffDraft) => ({
    id: `${idPrefix}-${field}`,
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `${idPrefix}-${field}-error` : undefined,
  });

  return (
    <section ref={sectionRef} className="cx-energy-block cx-energy-tariff" aria-labelledby={`${idPrefix}-title`}>
      <h3 id={`${idPrefix}-title`} className="cx-energy-block__title">
        {t('consumption.energy.tariff.title')}
      </h3>
      {draft === null ? (
        <>
          {tariff ? <TariffSummary tariff={tariff} /> : <p>{t('consumption.energy.tariff.none')}</p>}
          <p className="cx-energy-block__hint">
            {canConfigure ? t('consumption.energy.tariff.shared') : t('consumption.energy.tariff.adminOnly')}
          </p>
          {canConfigure ? (
            <button type="button" className="ui-button cx-energy-tariff__open" onClick={open}>
              {tariff ? t('consumption.energy.tariff.edit') : t('consumption.energy.tariff.set')}
            </button>
          ) : null}
        </>
      ) : (
        <form className="cx-energy-tariff__form" onSubmit={onSubmit} noValidate>
          <Field id={`${idPrefix}-dayPrice`} label={t('consumption.energy.tariff.dayPrice')} error={errors.dayPrice}>
            <input
              {...inputProps('dayPrice')}
              className="ui-input cx-energy-input"
              inputMode="decimal"
              autoComplete="off"
              value={draft.dayPrice}
              onChange={(event) => update({ dayPrice: event.target.value })}
            />
          </Field>
          <label className="cx-energy-check">
            <input
              type="checkbox"
              checked={draft.nightEnabled}
              onChange={(event) => update({ nightEnabled: event.target.checked })}
            />
            <span>{t('consumption.energy.tariff.nightEnabled')}</span>
          </label>
          {draft.nightEnabled ? (
            <div className="cx-energy-tariff__night">
              <Field id={`${idPrefix}-nightPrice`} label={t('consumption.energy.tariff.nightPrice')} error={errors.nightPrice}>
                <input
                  {...inputProps('nightPrice')}
                  className="ui-input cx-energy-input"
                  inputMode="decimal"
                  autoComplete="off"
                  value={draft.nightPrice}
                  onChange={(event) => update({ nightPrice: event.target.value })}
                />
              </Field>
              {(['nightStartHour', 'nightEndHour'] as const).map((field) => (
                <Field
                  key={field}
                  id={`${idPrefix}-${field}`}
                  label={t(field === 'nightStartHour' ? 'consumption.energy.tariff.nightStart' : 'consumption.energy.tariff.nightEnd')}
                  error={errors[field]}
                >
                  <select
                    {...inputProps(field)}
                    className="ui-input cx-energy-input"
                    value={draft[field]}
                    onChange={(event) => update({ [field]: event.target.value })}
                  >
                    {HOURS.map((hour) => (
                      <option key={hour} value={String(hour)}>
                        {formatClockHour(formatDate, hour)}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
          ) : null}
          <Field id={`${idPrefix}-monthlyFee`} label={t('consumption.energy.tariff.monthlyFee')} error={errors.monthlyFee}>
            <input
              {...inputProps('monthlyFee')}
              className="ui-input cx-energy-input"
              inputMode="decimal"
              autoComplete="off"
              value={draft.monthlyFee}
              onChange={(event) => update({ monthlyFee: event.target.value })}
            />
          </Field>
          <div className="cx-energy-tariff__actions">
            <button type="submit" className="ui-button ui-button-primary" disabled={saving}>
              {saving ? t('consumption.energy.tariff.saving') : t('consumption.energy.tariff.save')}
            </button>
            <button type="button" className="ui-button" disabled={saving} onClick={() => setDraft(null)}>
              {t('consumption.energy.tariff.cancel')}
            </button>
            {tariff ? (
              <button type="button" className="ui-button ui-button-danger" disabled={saving} onClick={() => void submit(null)}>
                {t('consumption.energy.tariff.remove')}
              </button>
            ) : null}
          </div>
        </form>
      )}
      <p className="cx-energy-block__status" role="status">
        {message ? t(message) : ''}
      </p>
    </section>
  );
}
