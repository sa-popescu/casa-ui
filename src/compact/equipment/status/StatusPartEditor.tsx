import { useId } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { useProfileText } from '../appliances/useProfileText';
import type { ProfileText, StatusPart, StatusShow, StatusSource, StatusStep, StatusValue } from '../profiles/profileTypes';
import { Field } from '../profileEditor/editorParts';
import { useEditedText } from '../profileEditor/IdentitySection';

/**
 * One part of a status line being edited, and the large number: where it
 * reads (a part of the kind, or one of the device's own entities), what of
 * it (the state or an attribute the entity has now), how it says it, the
 * words around it and when it shows. Nothing is saved from here.
 */

export type SourceOption = {
  from: StatusSource;
  label: string;
  // The entity it is now (a kind's part on the device shown), for its attributes.
  entityId: string | null;
};

export const sourceKey = (from: StatusSource) => ('slot' in from ? `slot:${from.slot}` : `entity:${from.entity}`);

const SHOWS: readonly StatusShow[] = ['text', 'raw', 'onOff', 'number', 'time'];
const STEPS: ReadonlyArray<[string, StatusStep | undefined, TranslationKey]> = [
  ['asIs', undefined, 'equipment.status.edit.step.asIs'],
  ['auto', 'auto', 'equipment.status.edit.step.auto'],
  ['1', 1, 'equipment.status.edit.step.whole'],
  ['0.5', 0.5, 'equipment.status.edit.step.half'],
  ['0.1', 0.1, 'equipment.status.edit.step.one'],
  ['0.01', 0.01, 'equipment.status.edit.step.two'],
];
// Attributes about the entity rather than its value.
const NOT_VALUES = new Set(['friendly_name', 'icon', 'entity_picture', 'supported_features', 'attribution', 'device_class', 'unit_of_measurement', 'state_class']);
const MAX_SHOWN = 24;

const shownValue = (value: unknown) => {
  const text = String(value);
  return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text;
};

/** The attributes an entity has now that hold one value, with that value. */
export function attributeOptions(states: HaEntityStateMap, entityId: string | null): Array<[string, string]> {
  const attributes = entityId ? states[entityId]?.rawAttributes ?? {} : {};
  return Object.entries(attributes)
    .filter(([name, value]) => !NOT_VALUES.has(name) && ['string', 'number', 'boolean'].includes(typeof value))
    .map(([name, value]): [string, string] => [name, shownValue(value)])
    .sort(([left], [right]) => left.localeCompare(right));
}

/** A part's words as the household edits them: Casa UI's with "{}" where the value goes. */
export function useWordsText() {
  const { t } = useI18n();
  const text = useProfileText();
  return (words: ProfileText | undefined) => {
    if (!words) return '';
    if ('text' in words) return text(words);
    // Three takes the everyday plural in every language Casa UI speaks.
    return t(words.key, { value: '{}', time: '{}', count: 3 }).replace(/(^|\D)3(?!\d)/, '$1{}');
  };
}

type ReadingProps = {
  reading: StatusValue;
  sources: readonly SourceOption[];
  states: HaEntityStateMap;
  number: boolean;
  onChange: (patch: Partial<StatusValue>) => void;
};

/** Where a part or the large number reads, what of it, and for a number its unit and rounding. */
function ReadingFields({ reading, sources, states, number, onChange }: ReadingProps) {
  const { t } = useI18n();
  const current = sources.find((option) => sourceKey(option.from) === sourceKey(reading.from));
  const attributes = attributeOptions(states, current?.entityId ?? null);
  const [first, fallback] = reading.attributes ?? [];
  const withStored = (name: string | undefined) => (name && !attributes.some(([entry]) => entry === name) ? [[name, ''] as [string, string], ...attributes] : attributes);
  const nowState = current?.entityId ? states[current.entityId]?.state : undefined;
  const pick = (name: string, other: string | undefined) => onChange({ attributes: name ? [name, ...(other && other !== name ? [other] : [])] : undefined });
  return (
    <div className="cx-pe-grid">
      <Field label={t('equipment.status.edit.from')}>
        {(id) => (
          <select id={id} className="cx-pe-input" value={sourceKey(reading.from)} onChange={(event) => {
            const option = sources.find((entry) => sourceKey(entry.from) === event.target.value);
            if (option) onChange({ from: option.from, attributes: undefined });
          }}>
            {current ? null : <option value={sourceKey(reading.from)}>{t('equipment.status.edit.missingSource', { name: 'slot' in reading.from ? reading.from.slot : reading.from.entity })}</option>}
            {sources.map((option) => <option key={sourceKey(option.from)} value={sourceKey(option.from)}>{option.label}</option>)}
          </select>
        )}
      </Field>
      <Field label={t('equipment.status.edit.what')}>
        {(id) => (
          <select id={id} className="cx-pe-input" value={first ?? ''} onChange={(event) => pick(event.target.value, fallback)}>
            <option value="">{nowState !== undefined ? t('equipment.status.edit.stateNow', { value: shownValue(nowState) }) : t('equipment.status.edit.state')}</option>
            {withStored(first).map(([name, value]) => (
              <option key={name} value={name}>{value ? t('equipment.status.edit.attributeNow', { name, value }) : t('equipment.status.edit.attribute', { name })}</option>
            ))}
          </select>
        )}
      </Field>
      {first ? (
        <Field label={t('equipment.status.edit.orAttribute')}>
          {(id) => (
            <select id={id} className="cx-pe-input" value={fallback ?? ''} onChange={(event) => pick(first, event.target.value || undefined)}>
              <option value="">{t('equipment.status.edit.orNothing')}</option>
              {withStored(fallback).filter(([name]) => name !== first).map(([name]) => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
        </Field>
      ) : null}
      {number ? (
        <>
          <Field label={t('equipment.status.edit.unit')}>
            {(id) => <input id={id} className="cx-pe-input" maxLength={8} value={reading.unit ?? ''} onChange={(event) => onChange({ unit: event.target.value.trim() ? event.target.value : undefined })} />}
          </Field>
          <Field label={t('equipment.status.edit.step')}>
            {(id) => (
              <select id={id} className="cx-pe-input" value={reading.step === undefined ? 'asIs' : String(reading.step)} onChange={(event) => onChange({ step: STEPS.find(([key]) => key === event.target.value)?.[1] })}>
                {STEPS.some(([, step]) => step === reading.step) ? null : <option value={String(reading.step)}>{String(reading.step)}</option>}
                {STEPS.map(([key, , label]) => <option key={key} value={key}>{t(label)}</option>)}
              </select>
            )}
          </Field>
        </>
      ) : null}
    </div>
  );
}

/** Words of a part: the household's in the language on screen, or Casa UI's until they are changed. */
function WordsField({ label, words, placeholder, onChange }: { label: string; words: ProfileText | undefined; placeholder?: string; onChange: (words: ProfileText | undefined) => void }) {
  const { t } = useI18n();
  const edited = useEditedText();
  const wordsText = useWordsText();
  const fromCasa = Boolean(words && 'key' in words);
  return (
    <Field label={label} hint={fromCasa ? t('equipment.status.edit.wordsCasa') : undefined}>
      {(id) => (
        <input
          id={id}
          className="cx-pe-input"
          maxLength={80}
          value={wordsText(words)}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value.trim() ? edited(words ?? { text: {} }, event.target.value) : undefined)}
        />
      )}
    </Field>
  );
}

type PartProps = {
  part: StatusPart;
  sources: readonly SourceOption[];
  // The kind's parts, for "while another part is on".
  slots: readonly string[];
  states: HaEntityStateMap;
  onChange: (part: StatusPart) => void;
};

export function StatusPartEditor({ part, sources, slots, states, onChange }: PartProps) {
  const { t } = useI18n();
  const radioName = useId();
  const set = (patch: Partial<StatusPart>) => {
    const next: Record<string, unknown> = { ...part, ...patch };
    Object.keys(patch).forEach((key) => next[key] === undefined && delete next[key]);
    onChange(next as StatusPart);
  };
  const otherSlots = slots.filter((slot) => !('slot' in part.from) || slot !== part.from.slot);
  const whenKind = part.when === undefined ? 'always' : part.when === 'on' ? 'on' : 'other';
  const whenSlot = typeof part.when === 'object' ? part.when.slot : null;

  return (
    <div className="cx-pe-action">
      <ReadingFields reading={part} sources={sources} states={states} number={part.show === 'number'} onChange={set} />

      <fieldset className="cx-pe-fieldset">
        <legend className="cx-pe-field__label">{t('equipment.status.edit.how')}</legend>
        {SHOWS.map((show) => (
          <label key={show} className="cx-pe-check">
            <input type="radio" name={`${radioName}-show`} checked={part.show === show} onChange={() => set({ show, ...(show === 'number' ? {} : { unit: undefined, step: undefined }) })} />
            {t(`equipment.status.edit.show.${show}` as TranslationKey)}
          </label>
        ))}
      </fieldset>

      <div className="cx-pe-grid">
        <WordsField
          label={t(part.show === 'onOff' ? 'equipment.status.edit.onWords' : 'equipment.status.edit.words')}
          words={part.words}
          placeholder={part.show === 'onOff' ? t('equipment.state.on') : undefined}
          onChange={(words) => set({ words })}
        />
        {part.show === 'onOff' || part.show === 'text' || part.show === 'raw' ? (
          <WordsField
            label={t(part.show === 'onOff' ? 'equipment.status.edit.offWords' : 'equipment.status.edit.offWordsOptional')}
            words={part.offWords}
            placeholder={part.show === 'onOff' ? t('equipment.state.off') : undefined}
            onChange={(offWords) => set({ offWords })}
          />
        ) : null}
      </div>
      {part.show === 'onOff' ? null : <p className="cx-pe-hint">{t('equipment.status.edit.wordsHint')}</p>}

      <fieldset className="cx-pe-fieldset">
        <legend className="cx-pe-field__label">{t('equipment.status.edit.when')}</legend>
        <label className="cx-pe-check">
          <input type="radio" name={`${radioName}-when`} checked={whenKind === 'always'} onChange={() => set({ when: undefined })} />
          {t('equipment.status.edit.when.always')}
        </label>
        <label className="cx-pe-check">
          <input type="radio" name={`${radioName}-when`} checked={whenKind === 'on'} onChange={() => set({ when: 'on' })} />
          {t('equipment.status.edit.when.on')}
        </label>
        <label className="cx-pe-check">
          <input type="radio" name={`${radioName}-when`} checked={whenKind === 'other'} disabled={otherSlots.length === 0} onChange={() => set({ when: { slot: otherSlots[0]! } })} />
          {t('equipment.status.edit.when.other')}
        </label>
      </fieldset>
      {whenSlot !== null ? (
        <Field label={t('equipment.status.edit.when.slot')}>
          {(id) => (
            <select id={id} className="cx-pe-input" value={whenSlot} onChange={(event) => set({ when: { slot: event.target.value } })}>
              {otherSlots.includes(whenSlot) ? null : <option value={whenSlot}>{t('equipment.status.edit.missingSource', { name: whenSlot })}</option>}
              {otherSlots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
            </select>
          )}
        </Field>
      ) : null}
    </div>
  );
}

type ValueProps = { value: StatusValue; sources: readonly SourceOption[]; states: HaEntityStateMap; onChange: (value: StatusValue) => void };

/** The large number: where it reads, what of it, its unit and rounding. */
export function StatusValueEditor({ value, sources, states, onChange }: ValueProps) {
  const set = (patch: Partial<StatusValue>) => {
    const next: Record<string, unknown> = { ...value, ...patch };
    Object.keys(patch).forEach((key) => next[key] === undefined && delete next[key]);
    onChange(next as StatusValue);
  };
  return <ReadingFields reading={value} sources={sources} states={states} number onChange={set} />;
}
