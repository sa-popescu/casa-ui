import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import { useHaServices } from '../../shell/HaApiContext';
import { ActionEditor, ActionRowNote, type TargetOption } from '../actions/ActionEditor';
import { HOUSE_TARGET_SERVICES, domainOf, houseTargets, isActionServiceAllowed, newActionId, servicesOf } from '../actions/actionModel';
import type { ApplianceAction } from '../profiles/profileTypes';
import { RowActions, moved } from '../profileEditor/editorParts';
import type { Appliance } from './applianceModel';
import { useProfileText } from './useProfileText';

/**
 * The actions part of "Edit page" on one appliance: its kind's actions, each
 * kept on this device or left off it (they are changed in the kind's
 * editor), and actions of this device alone, on one of its entities or on a
 * script, a scene or a button of the house.
 */

type Props = {
  appliance: Appliance;
  states: HaEntityStateMap;
  hiddenActions: readonly string[];
  actions: readonly ApplianceAction[];
  onChange: (next: { hiddenActions: string[]; actions: ApplianceAction[] }) => void;
};

/** What one device's action may call: its own entities, then the house's scripts, scenes and buttons. */
function deviceTargets(appliance: Appliance, states: HaEntityStateMap): TargetOption[] {
  const own = appliance.entities
    .filter((entity) => !entity.hidden && isActionServiceAllowed(entity.domain, ''))
    .map((entity): TargetOption => ({ target: { entity: entity.entityId }, entityId: entity.entityId, label: `${entity.label} (${entity.entityId})` }));
  const ownIds = new Set(own.map((option) => option.entityId));
  const house = houseTargets(states)
    .filter((entry) => !ownIds.has(entry.entityId))
    .map((entry): TargetOption => ({ target: { entity: entry.entityId }, entityId: entry.entityId, label: `${entry.name} (${entry.entityId})`, house: true }));
  return [...own, ...house];
}

export function DeviceActionsEditor({ appliance, states, hiddenActions, actions, onChange }: Props) {
  const { t, locale } = useI18n();
  const text = useProfileText();
  const services = useHaServices();
  const [open, setOpen] = useState<string | null>(null);
  const kindActions = appliance.profile.actions ?? [];
  const targets = deviceTargets(appliance, states);
  const nameOf = (action: ApplianceAction) => text(action.label) || t('equipment.actions.untitled');
  const setOwn = (next: ApplianceAction[]) => onChange({ hiddenActions: [...hiddenActions], actions: next });

  const add = () => {
    const first = targets[0];
    const domain = first?.entityId ? domainOf(first.entityId) : '';
    const service = (first?.house ? HOUSE_TARGET_SERVICES.get(domain) : servicesOf(services, domain)[0]) ?? '';
    // Kept apart from the kind's ids, which a device may leave out by id.
    const action: ApplianceAction = {
      id: newActionId([...kindActions, ...actions]),
      label: { text: { [locale]: '' } },
      icon: 'zap',
      target: first?.target ?? { entity: appliance.primaryEntityId ?? '' },
      service,
    };
    setOwn([...actions, action]);
    setOpen(action.id);
  };

  return (
    <>
      {kindActions.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.page.actions.kind', { name: text(appliance.profile.name) })}</h2>
          <p className="cx-pe-hint">{t('equipment.page.actions.kindHint')}</p>
          <ul className="cx-pe-entities">
            {kindActions.map((action) => (
              <li key={action.id}>
                <label className="cx-pe-check">
                  <input
                    type="checkbox"
                    checked={!hiddenActions.includes(action.id)}
                    onChange={(event) =>
                      onChange({
                        hiddenActions: event.target.checked ? hiddenActions.filter((id) => id !== action.id) : [...hiddenActions, action.id],
                        actions: [...actions],
                      })
                    }
                  />
                  {t('equipment.page.actions.onThis', { name: nameOf(action) })}
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="cx-eq-panel">
        <h2 className="cx-eq-panel__title">{t('equipment.page.actions.own')}</h2>
        {actions.length === 0 ? <p className="cx-pe-hint">{t('equipment.actions.none')}</p> : null}
        <ol className="cx-pe-blocks">
          {actions.map((action, index) => (
            <li key={action.id} className="cx-pe-action-row">
              <div className="cx-pe-action-row__head">
                <span className="cx-pe-blocks__name">
                  {nameOf(action)}
                  <small>{`${action.service || '—'} · ${'entity' in action.target ? action.target.entity : action.target.slot}`}</small>
                  <ActionRowNote action={action} entityId={'entity' in action.target ? action.target.entity : null} states={states} />
                </span>
                <button type="button" className="ui-button" aria-expanded={open === action.id} onClick={() => setOpen(open === action.id ? null : action.id)}>
                  {open === action.id ? t('equipment.actions.edit.done') : t('equipment.actions.edit.open', { name: nameOf(action) })}
                </button>
                <RowActions
                  name={nameOf(action)}
                  index={index}
                  count={actions.length}
                  onMove={actions.length > 1 ? (to) => setOwn(moved(actions, index, to)) : undefined}
                  onRemove={() => setOwn(actions.filter((entry) => entry.id !== action.id))}
                />
              </div>
              {open === action.id ? (
                <ActionEditor
                  action={action}
                  targets={targets}
                  states={states}
                  shownOn={appliance.name}
                  onChange={(next) => setOwn(actions.map((entry) => (entry.id === action.id ? next : entry)))}
                />
              ) : null}
            </li>
          ))}
        </ol>
        <button type="button" className="ui-button cx-eq-start" disabled={actions.length >= 12 || targets.length === 0} onClick={add}>
          <Plus size={15} aria-hidden="true" />
          {t('equipment.actions.add')}
        </button>
      </section>
    </>
  );
}
