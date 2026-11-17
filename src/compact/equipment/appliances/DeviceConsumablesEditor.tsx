import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import { ConsumableEditor, newConsumableId, useConsumableSummary } from '../consumables/ConsumableEditor';
import type { ReplacedDates } from '../consumables/consumableModel';
import type { Consumable } from '../profiles/profileTypes';
import { RowActions, moved } from '../profileEditor/editorParts';
import type { SourceOption } from '../status/StatusPartEditor';
import type { Appliance } from './applianceModel';
import { useProfileText } from './useProfileText';

/**
 * The consumables part of "Edit page" on one appliance: its kind's, each
 * kept on this device or left off it (they are changed in the kind's
 * editor), and consumables of this device alone, by time or from one of
 * its own entities.
 */

const MAX_CONSUMABLES = 12;

type Props = {
  appliance: Appliance;
  states: HaEntityStateMap;
  dates: ReplacedDates;
  hidden: readonly string[];
  consumables: readonly Consumable[];
  onChange: (next: { hiddenConsumables: string[]; consumables: Consumable[] }) => void;
};

export function DeviceConsumablesEditor({ appliance, states, dates, hidden, consumables, onChange }: Props) {
  const { t, locale } = useI18n();
  const text = useProfileText();
  const summary = useConsumableSummary();
  const [open, setOpen] = useState<string | null>(null);
  const kindConsumables = appliance.profile.consumables ?? [];
  const nameOf = (consumable: Consumable) => text(consumable.label) || t('equipment.consumables.edit.untitled');
  const setOwn = (next: Consumable[]) => onChange({ hiddenConsumables: [...hidden], consumables: next });
  const sources = appliance.entities
    .filter((entity) => !entity.hidden)
    .map((entity): SourceOption => ({ from: { entity: entity.entityId }, entityId: entity.entityId, label: `${entity.label} (${entity.entityId})` }));

  const add = () => {
    const consumable: Consumable = { id: newConsumableId(), label: { text: { [locale]: '' } }, icon: 'wind', every: { amount: 3, unit: 'months' } };
    setOwn([...consumables, consumable]);
    setOpen(consumable.id);
  };

  return (
    <>
      {kindConsumables.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.page.consumables.kind', { name: text(appliance.profile.name) })}</h2>
          <p className="cx-pe-hint">{t('equipment.page.consumables.kindHint')}</p>
          <ul className="cx-pe-entities">
            {kindConsumables.map((consumable) => (
              <li key={consumable.id}>
                <label className="cx-pe-check">
                  <input
                    type="checkbox"
                    checked={!hidden.includes(consumable.id)}
                    onChange={(event) =>
                      onChange({
                        hiddenConsumables: event.target.checked ? hidden.filter((id) => id !== consumable.id) : [...hidden, consumable.id],
                        consumables: [...consumables],
                      })
                    }
                  />
                  {t('equipment.page.consumables.onThis', { name: nameOf(consumable) })}
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="cx-eq-panel">
        <h2 className="cx-eq-panel__title">{t('equipment.page.consumables.own')}</h2>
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
                  onMove={consumables.length > 1 ? (to) => setOwn(moved(consumables, index, to)) : undefined}
                  onRemove={() => setOwn(consumables.filter((entry) => entry.id !== consumable.id))}
                />
              </div>
              {open === consumable.id ? (
                <ConsumableEditor
                  consumable={consumable}
                  sources={sources}
                  states={states}
                  sample={appliance}
                  dates={dates}
                  onChange={(next) => setOwn(consumables.map((entry) => (entry.id === consumable.id ? next : entry)))}
                />
              ) : null}
            </li>
          ))}
        </ol>
        <button type="button" className="ui-button cx-eq-start" disabled={consumables.length >= MAX_CONSUMABLES} onClick={add}>
          <Plus size={15} aria-hidden="true" />
          {t('equipment.consumables.edit.add')}
        </button>
      </section>
    </>
  );
}
