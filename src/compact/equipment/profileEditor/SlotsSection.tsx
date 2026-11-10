import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { Appliance } from '../appliances/applianceModel';
import { BLOCK_CATALOGUE, isBlockType } from '../profiles/profileCatalogue';
import type { ApplianceProfile, SlotSpec } from '../profiles/profileTypes';
import { SelectorFields } from './ConditionEditor';
import type { HouseOptions } from './editorModel';
import { Field, RowActions, moved } from './editorParts';

/**
 * The parts of the appliance (its slots): which entity is the main control,
 * which are the readings… Each part says how to find its entities, tried in
 * order, and shows what it found on the device being previewed. The page's
 * blocks and the card read these parts by name.
 */

const SLOT_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

type Props = {
  draft: ApplianceProfile;
  options: HouseOptions;
  // The device shown in the preview, with the draft's slots resolved.
  preview: Appliance | null;
  onChange: (slots: ApplianceProfile['slots']) => void;
};

export function SlotsSection({ draft, options, preview, onChange }: Props) {
  const { t } = useI18n();
  const [newName, setNewName] = useState('');
  const slots = draft.slots;
  // The parts a block of the page draws: removing one empties that block.
  const used = new Set<string>(draft.blocks.flatMap((block) => (isBlockType(block.type) ? [...BLOCK_CATALOGUE[block.type].claims] : [])));
  [draft.active?.slot, draft.quick?.slot].forEach((slot) => slot && used.add(slot));
  const setSlot = (name: string, slot: SlotSpec) => onChange({ ...slots, [name]: slot });
  const canAdd = SLOT_NAME.test(newName) && !slots[newName];

  return (
    <>
      {Object.entries(slots).map(([name, slot]) => {
        const found = preview?.slots[name] ?? [];
        return (
          <details key={name} className="cx-eq-details cx-pe-slot">
            <summary>
              <strong>{name}</strong>
              <span className="cx-eq-muted">
                {preview
                  ? found.length > 0
                    ? found.map((entity) => entity.label).join(', ')
                    : t('equipment.types.slots.nothing', { name: preview.name })
                  : ''}
              </span>
            </summary>
            <div>
              {slot.find.map((selector, index) => (
                <div key={index} className="cx-pe-condition">
                  <div className="cx-pe-condition__head">
                    <span className="cx-pe-field__label">{t('equipment.types.slots.attempt', { number: index + 1 })}</span>
                    <RowActions
                      name={t('equipment.types.slots.attempt', { number: index + 1 })}
                      index={index}
                      count={slot.find.length}
                      onMove={slot.find.length > 1 ? (to) => setSlot(name, { ...slot, find: moved(slot.find, index, to) }) : undefined}
                      onRemove={slot.find.length > 1 ? () => setSlot(name, { ...slot, find: slot.find.filter((_, position) => position !== index) }) : undefined}
                    />
                  </div>
                  <SelectorFields selector={selector} options={options} onChange={(next) => setSlot(name, { ...slot, find: slot.find.map((entry, position) => (position === index ? next : entry)) })} />
                </div>
              ))}
              <button type="button" className="ui-button cx-pe-add" onClick={() => setSlot(name, { ...slot, find: [...slot.find, { domain: ['sensor'] }] })}>
                <Plus size={15} aria-hidden="true" />
                {t('equipment.types.slots.addAttempt')}
              </button>
              <div className="cx-pe-grid">
                <Field label={t('equipment.types.slots.pick')}>
                  {(id) => (
                    <select id={id} className="cx-pe-input" value={slot.pick ?? 'one'} onChange={(event) => setSlot(name, { ...slot, pick: event.target.value as SlotSpec['pick'] })}>
                      <option value="one">{t('equipment.types.slots.pickOne')}</option>
                      <option value="all">{t('equipment.types.slots.pickAll')}</option>
                    </select>
                  )}
                </Field>
                <Field label={t('equipment.types.slots.visible')}>
                  {(id) => (
                    <select id={id} className="cx-pe-input" value={slot.visible ?? 'prefer'} onChange={(event) => setSlot(name, { ...slot, visible: event.target.value as SlotSpec['visible'] })}>
                      <option value="prefer">{t('equipment.types.slots.visiblePrefer')}</option>
                      <option value="only">{t('equipment.types.slots.visibleOnly')}</option>
                      <option value="any">{t('equipment.types.slots.visibleAny')}</option>
                    </select>
                  )}
                </Field>
              </div>
              {used.has(name) ? (
                <p className="cx-pe-hint">{t('equipment.types.slots.inUse')}</p>
              ) : (
                <button
                  type="button"
                  className="ui-button"
                  onClick={() => {
                    const { [name]: _removed, ...rest } = slots;
                    onChange(rest);
                  }}
                >
                  {t('equipment.types.slots.remove', { name })}
                </button>
              )}
            </div>
          </details>
        );
      })}
      {Object.keys(slots).length === 0 ? <p className="cx-pe-hint">{t('equipment.types.slots.empty')}</p> : null}
      <div className="cx-pe-inline">
        <Field label={t('equipment.types.slots.newName')} hint={t('equipment.types.slots.newNameHint')}>
          {(id) => <input id={id} className="cx-pe-input" value={newName} autoCapitalize="none" spellCheck={false} maxLength={40} onChange={(event) => setNewName(event.target.value.trim())} />}
        </Field>
        <button
          type="button"
          className="ui-button cx-pe-add"
          disabled={!canAdd}
          onClick={() => {
            onChange({ ...slots, [newName]: { find: [{ domain: ['sensor'], category: ['none'] }] } });
            setNewName('');
          }}
        >
          <Plus size={15} aria-hidden="true" />
          {t('equipment.types.slots.add')}
        </button>
      </div>
    </>
  );
}
