import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import type { Appliance } from '../appliances/applianceModel';
import { useProfileText } from '../appliances/useProfileText';
import { ConsumableEditor, newConsumableId, useConsumableSummary } from '../consumables/ConsumableEditor';
import type { ReplacedDates } from '../consumables/consumableModel';
import type { ApplianceProfile, Consumable } from '../profiles/profileTypes';
import type { SourceOption } from '../status/StatusPartEditor';
import { RowActions, moved } from './editorParts';

/**
 * What every appliance of the kind replaces or refills. A sensor is a part
 * of the appliance (a slot), never a set entity, so the kind carries to
 * another house; where each one stands is shown on the device the page
 * section previews. One consumable is open at a time.
 */

const MAX_CONSUMABLES = 12;

type Props = {
  draft: ApplianceProfile;
  // The device the page section previews, drawn with the draft.
  preview: Appliance | null;
  states: HaEntityStateMap;
  dates: ReplacedDates;
  onChange: (patch: Partial<ApplianceProfile>) => void;
};

export function ConsumablesSection({ draft, preview, states, dates, onChange }: Props) {
  const { t, locale } = useI18n();
  const text = useProfileText();
  const summary = useConsumableSummary();
  const [open, setOpen] = useState<string | null>(null);
  const consumables = draft.consumables ?? [];
  // No list left is no part of the profile, so a built-in one stays as shipped.
  const setConsumables = (next: Consumable[]) => onChange({ consumables: next.length > 0 ? next : undefined });
  const nameOf = (consumable: Consumable) => text(consumable.label) || t('equipment.consumables.edit.untitled');
  const sources = Object.keys(draft.slots).map((slot): SourceOption => {
    const entity = preview?.slots[slot]?.[0];
    return { from: { slot }, entityId: entity?.entityId ?? null, label: entity ? `${slot} · ${entity.label} (${entity.domain})` : slot };
  });

  const add = () => {
    const consumable: Consumable = { id: newConsumableId(), label: { text: { [locale]: '' } }, icon: 'wind', every: { amount: 3, unit: 'months' } };
    setConsumables([...consumables, consumable]);
    setOpen(consumable.id);
  };

  return (
    <>
      {consumables.length === 0 ? <p className="cx-pe-hint">{t('equipment.consumables.edit.none')}</p> : null}
      <ol className="cx-pe-blocks">
        {consumables.map((consumable, index) => (
          <li key={consumable.id} className="cx-pe-action-row">
            <div className="cx-pe-action-row__head">
              <span className="cx-pe-blocks__name">
                {nameOf(consumable)}
                <small>{summary(consumable)}</small>
              </span>
              <button type="button" className="ui-button" aria-expanded={open === consumable.id} onClick={() => setOpen(open === consumable.id ? null : consumable.id)}>
                {open === consumable.id ? t('equipment.actions.edit.done') : t('equipment.actions.edit.open', { name: nameOf(consumable) })}
              </button>
              <RowActions
                name={nameOf(consumable)}
                index={index}
                count={consumables.length}
                onMove={consumables.length > 1 ? (to) => setConsumables(moved(consumables, index, to)) : undefined}
                onRemove={() => setConsumables(consumables.filter((entry) => entry.id !== consumable.id))}
              />
            </div>
            {open === consumable.id ? (
              <ConsumableEditor
                consumable={consumable}
                sources={sources}
                states={states}
                sample={preview}
                dates={dates}
                onChange={(next) => setConsumables(consumables.map((entry) => (entry.id === consumable.id ? next : entry)))}
              />
            ) : null}
          </li>
        ))}
      </ol>
      <button type="button" className="ui-button cx-eq-start" disabled={consumables.length >= MAX_CONSUMABLES} onClick={add}>
        <Plus size={15} aria-hidden="true" />
        {t('equipment.consumables.edit.add')}
      </button>
    </>
  );
}
