import { useId } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import type { Appliance } from '../appliances/applianceModel';
import { useProfileText } from '../appliances/useProfileText';
import { ICON_NAMES } from '../profiles/profileCatalogue';
import type { Consumable, ConsumableUnit } from '../profiles/profileTypes';
import { Field } from '../profileEditor/editorParts';
import { useEditedText } from '../profileEditor/IdentitySection';
import { sourceKey, type SourceOption } from '../status/StatusPartEditor';
import { consumableState, type ReplacedDates } from './consumableModel';
import { useConsumableTexts } from './useConsumableTexts';

/**
 * One consumable being edited, on a kind or on one device: its name and
 * icon, and how it is known to need replacing: by time (every so many days,
 * weeks or months, "soon" some days before) or from a sensor (a flag, or a
 * number with the level at which it needs replacing). Under it, where it
 * stands now on a device shown. Nothing is saved from here.
 */

const UNITS: readonly ConsumableUnit[] = ['days', 'weeks', 'months'];
const SOON_DAYS = [0, 3, 7, 14, 30] as const;

export const newConsumableId = () => `c${Date.now().toString(36)}`;

type Props = {
  consumable: Consumable;
  // What it may read: the kind's parts, or one device's entities.
  sources: readonly SourceOption[];
  states: HaEntityStateMap;
  // A device it is shown on, and the dates the integration keeps.
  sample?: Appliance | null;
  dates?: ReplacedDates;
  onChange: (next: Consumable) => void;
};

/** A short line for a consumable in a list: how often, or which sensor. */
export function useConsumableSummary() {
  const { t } = useI18n();
  const words = useConsumableTexts();
  return (consumable: Consumable) =>
    consumable.every
      ? words.every(consumable.every)
      : t('equipment.consumables.edit.summarySensor', { name: consumable.sensor ? ('slot' in consumable.sensor ? consumable.sensor.slot : consumable.sensor.entity) : '' });
}

export function ConsumableEditor({ consumable, sources, states, sample, dates = {}, onChange }: Props) {
  const { t } = useI18n();
  const text = useProfileText();
  const edited = useEditedText();
  const words = useConsumableTexts();
  const radioName = useId();
  const byTime = Boolean(consumable.every);

  const set = (patch: Partial<Consumable>) => {
    const next: Record<string, unknown> = { ...consumable, ...patch };
    Object.keys(patch).forEach((key) => next[key] === undefined && delete next[key]);
    onChange(next as Consumable);
  };
  const toTime = () => set({ every: consumable.every ?? { amount: 3, unit: 'months' }, sensor: undefined, below: undefined });
  const toSensor = () => {
    const first = sources[0];
    if (first) set({ sensor: consumable.sensor ?? first.from, every: undefined, soonDays: undefined });
  };

  // Where it stands now on the device shown.
  const current = consumable.sensor ? sources.find((option) => sourceKey(option.from) === sourceKey(consumable.sensor!)) : undefined;
  const state = sample ? consumableState({ consumable, source: 'kind', sensorEntityId: consumable.every ? null : current?.entityId ?? null }, sample.id, dates, states, Date.now()) : null;
  const now = Date.now();
  const said = !state
    ? null
    : state.measure === 'time'
      ? state.level === 'unknown'
        ? t('equipment.consumables.unknown')
        : words.timing(state, now)
      : t(state.level === 'due' ? 'equipment.consumables.sensor.due' : state.level === 'ok' ? 'equipment.consumables.sensor.ok' : 'equipment.consumables.sensor.unknown');

  return (
    <div className="cx-pe-action">
      <div className="cx-pe-grid">
        <Field label={t('equipment.consumables.edit.label')} hint={t('equipment.types.identity.nameHint')}>
          {(id) => <input id={id} className="cx-pe-input" maxLength={40} value={text(consumable.label)} onChange={(event) => set({ label: edited(consumable.label, event.target.value) })} />}
        </Field>
        <Field label={t('equipment.types.identity.icon')}>
          {(id) => (
            <select id={id} className="cx-pe-input" value={consumable.icon} onChange={(event) => set({ icon: event.target.value })}>
              {ICON_NAMES.map((name) => (
                <option key={name} value={name}>{t(`equipment.types.icon.${name}` as TranslationKey)}</option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <fieldset className="cx-pe-fieldset">
        <legend className="cx-pe-field__label">{t('equipment.consumables.edit.how')}</legend>
        <label className="cx-pe-check">
          <input type="radio" name={radioName} checked={byTime} onChange={toTime} />
          {t('equipment.consumables.edit.byTime')}
        </label>
        <label className="cx-pe-check">
          <input type="radio" name={radioName} checked={!byTime} disabled={sources.length === 0} onChange={toSensor} />
          {t('equipment.consumables.edit.bySensor')}
        </label>
      </fieldset>

      {consumable.every ? (
        <div className="cx-pe-grid">
          <Field label={t('equipment.consumables.edit.amount')}>
            {(id) => (
              <input
                id={id}
                className="cx-pe-input"
                type="number"
                min={1}
                max={365}
                step={1}
                value={consumable.every!.amount}
                onChange={(event) => set({ every: { ...consumable.every!, amount: Math.min(365, Math.max(1, Math.round(Number(event.target.value) || 1))) } })}
              />
            )}
          </Field>
          <Field label={t('equipment.consumables.edit.unit')}>
            {(id) => (
              <select id={id} className="cx-pe-input" value={consumable.every!.unit} onChange={(event) => set({ every: { ...consumable.every!, unit: event.target.value as ConsumableUnit } })}>
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>{t(`equipment.consumables.unit.${unit}` as TranslationKey)}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('equipment.consumables.edit.soon')}>
            {(id) => (
              <select id={id} className="cx-pe-input" value={consumable.soonDays ?? 7} onChange={(event) => set({ soonDays: Number(event.target.value) })}>
                {(SOON_DAYS as readonly number[]).includes(consumable.soonDays ?? 7) ? null : <option value={consumable.soonDays}>{consumable.soonDays}</option>}
                {SOON_DAYS.map((days) => (
                  <option key={days} value={days}>{days === 0 ? t('equipment.consumables.edit.soonNone') : t('equipment.consumables.edit.soonDays', { count: days })}</option>
                ))}
              </select>
            )}
          </Field>
        </div>
      ) : (
        <>
          <Field label={t('equipment.consumables.edit.sensor')}>
            {(id) => (
              <select
                id={id}
                className="cx-pe-input"
                value={consumable.sensor ? sourceKey(consumable.sensor) : ''}
                onChange={(event) => {
                  const option = sources.find((entry) => sourceKey(entry.from) === event.target.value);
                  if (option) set({ sensor: option.from });
                }}
              >
                {current || !consumable.sensor ? null : (
                  <option value={sourceKey(consumable.sensor)}>
                    {t('equipment.status.edit.missingSource', { name: 'slot' in consumable.sensor ? consumable.sensor.slot : consumable.sensor.entity })}
                  </option>
                )}
                {sources.map((option) => (
                  <option key={sourceKey(option.from)} value={sourceKey(option.from)}>{option.label}</option>
                ))}
              </select>
            )}
          </Field>
          <label className="cx-pe-check">
            <input type="checkbox" checked={consumable.below !== undefined} onChange={(event) => set({ below: event.target.checked ? 10 : undefined })} />
            {t('equipment.consumables.edit.isNumber')}
          </label>
          {consumable.below !== undefined ? (
            <Field label={t('equipment.consumables.edit.below')}>
              {(id) => (
                <input id={id} className="cx-pe-input" type="number" value={consumable.below} onChange={(event) => set({ below: Number(event.target.value) || 0 })} />
              )}
            </Field>
          ) : (
            <p className="cx-pe-hint">{t('equipment.consumables.edit.flagHint')}</p>
          )}
        </>
      )}

      {sample && said ? <p className="cx-pe-hint" role="status">{t('equipment.consumables.edit.now', { name: sample.name, status: said })}</p> : null}
    </div>
  );
}
