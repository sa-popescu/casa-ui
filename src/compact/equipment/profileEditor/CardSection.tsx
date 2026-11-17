import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import type { Appliance } from '../appliances/applianceModel';
import { useProfileText } from '../appliances/useProfileText';
import { STATUS_PRESET_NAMES } from '../profiles/profileCatalogue';
import { statusLineOf } from '../status/builtInLines';
import { StatusLineEditor } from '../status/StatusLineEditor';
import type { SourceOption } from '../status/StatusPartEditor';
import type { ActiveRule, ApplianceProfile, QuickAction } from '../profiles/profileTypes';
import { Field } from './editorParts';
import { useEditedText } from './IdentitySection';

/**
 * What an appliance's card says and does: the line under its name (one of
 * Casa UI's, changed part by part, or the household's own), when it
 * counts as running (two separate things: a feeder's button is not what
 * says it is feeding), and the one action worth a tap from the list.
 */

// What a card's action may call: a service of its entity's own domain.
const QUICK_SERVICES = ['press', 'turn_on', 'turn_off', 'toggle', 'set_value', 'start', 'stop'] as const;
const OFF_STATES = ['off', 'unavailable', 'unknown', 'standby', 'idle', ''];

type Props = {
  draft: ApplianceProfile;
  // The devices of the kind, drawn with the draft: the line is shown on them.
  previews: readonly Appliance[];
  states: HaEntityStateMap;
  onChange: (patch: Partial<ApplianceProfile>) => void;
};

// The start-from choice for a line that is no longer one of Casa UI's.
const OWN_LINE = '';

/** The parts of the draft a line may read, with their entity on the first device shown. */
function slotSources(draft: ApplianceProfile, preview: Appliance | undefined): SourceOption[] {
  return Object.keys(draft.slots).map((slot) => {
    const entity = preview?.slots[slot]?.[0];
    return { from: { slot }, entityId: entity?.entityId ?? null, label: entity ? `${slot} · ${entity.label} (${entity.domain})` : slot };
  });
}

const splitStates = (text: string) => text.split(',').map((state) => state.trim()).filter(Boolean);

export function CardSection({ draft, previews, states, onChange }: Props) {
  const { t, locale } = useI18n();
  const text = useProfileText();
  const edited = useEditedText();
  const slotNames = Object.keys(draft.slots);
  const firstSlot = slotNames.includes('primary') ? 'primary' : slotNames[0];
  const active = draft.active;
  const quick = draft.quick;
  const setActive = (next: ActiveRule | undefined) => onChange({ active: next });
  const setQuick = (next: QuickAction | undefined) => onChange({ quick: next });
  const slotOptions = (current: string) => (
    <>
      {slotNames.includes(current) ? null : <option value={current}>{current}</option>}
      {slotNames.map((name) => (
        <option key={name} value={name}>{name}</option>
      ))}
    </>
  );

  return (
    <>
      <h3 className="cx-pe-subtitle">{t('equipment.types.card.status')}</h3>
      <p className="cx-pe-hint">{t('equipment.status.edit.intro')}</p>
      <Field label={t('equipment.status.edit.startFrom')} hint={t('equipment.status.edit.startFromHint')}>
        {(id) => (
          <select
            id={id}
            className="cx-pe-input"
            value={typeof draft.status === 'string' ? draft.status : OWN_LINE}
            onChange={(event) => event.target.value !== OWN_LINE && onChange({ status: event.target.value })}
          >
            {typeof draft.status === 'string' ? null : <option value={OWN_LINE}>{t('equipment.status.edit.ownLine')}</option>}
            {STATUS_PRESET_NAMES.map((name) => (
              <option key={name} value={name}>{t(`equipment.types.status.${name}` as TranslationKey)}</option>
            ))}
          </select>
        )}
      </Field>
      <StatusLineEditor
        line={statusLineOf(draft.status)}
        sources={slotSources(draft, previews[0])}
        slots={slotNames}
        states={states}
        previews={previews}
        onChange={(status) => onChange({ status })}
      />

      <label className="cx-pe-check">
        <input
          type="checkbox"
          checked={Boolean(active)}
          disabled={!firstSlot}
          onChange={(event) => setActive(event.target.checked && firstSlot ? { slot: firstSlot, isNot: OFF_STATES } : undefined)}
        />
        {t('equipment.types.card.active')}
      </label>
      {active ? (
        <div className="cx-pe-grid">
          <Field label={t('equipment.types.card.activeSlot')}>
            {(id) => (
              <select id={id} className="cx-pe-input" value={active.slot} onChange={(event) => setActive({ ...active, slot: event.target.value })}>
                {slotOptions(active.slot)}
              </select>
            )}
          </Field>
          <Field label={t('equipment.types.card.activeMode')}>
            {(id) => (
              <select
                id={id}
                className="cx-pe-input"
                value={active.is ? 'is' : 'isNot'}
                onChange={(event) => setActive(event.target.value === 'is' ? { slot: active.slot, is: active.is ?? ['on'] } : { slot: active.slot, isNot: active.isNot ?? OFF_STATES })}
              >
                <option value="isNot">{t('equipment.types.card.activeIsNot')}</option>
                <option value="is">{t('equipment.types.card.activeIs')}</option>
              </select>
            )}
          </Field>
          <Field label={t('equipment.types.card.activeStates')} hint={t('equipment.types.card.activeStatesHint')}>
            {(id) => (
              <input
                id={id}
                className="cx-pe-input"
                defaultValue={(active.is ?? active.isNot ?? []).filter(Boolean).join(', ')}
                key={active.is ? 'is' : 'isNot'}
                autoCapitalize="none"
                onChange={(event) => {
                  const states = splitStates(event.target.value);
                  setActive(active.is ? { slot: active.slot, is: states.length > 0 ? states : ['on'] } : { slot: active.slot, isNot: [...states, ''] });
                }}
              />
            )}
          </Field>
        </div>
      ) : null}

      <label className="cx-pe-check">
        <input
          type="checkbox"
          checked={Boolean(quick)}
          disabled={!firstSlot}
          onChange={(event) => setQuick(event.target.checked && firstSlot ? { slot: firstSlot, service: 'press', label: { text: { [locale]: '' } } } : undefined)}
        />
        {t('equipment.types.card.quick')}
      </label>
      {quick ? (
        <div className="cx-pe-grid">
          <Field label={t('equipment.types.card.quickLabel')}>
            {(id) => <input id={id} className="cx-pe-input" maxLength={40} value={text(quick.label)} onChange={(event) => setQuick({ ...quick, label: edited(quick.label, event.target.value) })} />}
          </Field>
          <Field label={t('equipment.types.card.quickSlot')} hint={t('equipment.types.card.quickSlotHint')}>
            {(id) => (
              <select id={id} className="cx-pe-input" value={quick.slot} onChange={(event) => setQuick({ ...quick, slot: event.target.value })}>
                {slotOptions(quick.slot)}
              </select>
            )}
          </Field>
          <Field label={t('equipment.types.card.quickService')}>
            {(id) => (
              <select
                id={id}
                className="cx-pe-input"
                value={quick.service}
                onChange={(event) => {
                  const { data: _data, ...rest } = quick;
                  setQuick(event.target.value === 'set_value' ? { ...rest, service: 'set_value', data: { value: 1 } } : { ...rest, service: event.target.value });
                }}
              >
                {QUICK_SERVICES.includes(quick.service as (typeof QUICK_SERVICES)[number]) ? null : <option value={quick.service}>{quick.service}</option>}
                {QUICK_SERVICES.map((service) => (
                  <option key={service} value={service}>{t(`equipment.types.service.${service}` as TranslationKey)}</option>
                ))}
              </select>
            )}
          </Field>
          {quick.service === 'set_value' ? (
            <Field label={t('equipment.types.card.quickValue')}>
              {(id) => (
                <input
                  id={id}
                  className="cx-pe-input"
                  type="number"
                  value={Number(quick.data?.value ?? 1)}
                  onChange={(event) => setQuick({ ...quick, data: { value: Number(event.target.value) || 0 } })}
                />
              )}
            </Field>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
