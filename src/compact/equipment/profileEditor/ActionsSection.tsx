import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../types/ha';
import { useHaServices } from '../../shell/HaApiContext';
import { ActionEditor, ActionRowNote, type TargetOption } from '../actions/ActionEditor';
import { domainOf, isActionServiceAllowed, newActionId, servicesOf } from '../actions/actionModel';
import type { Appliance } from '../appliances/applianceModel';
import { useProfileText } from '../appliances/useProfileText';
import type { ApplianceAction, ApplianceProfile } from '../profiles/profileTypes';
import { RowActions, moved } from './editorParts';

/**
 * The buttons on the page of every appliance of the kind. Each calls a part
 * of the appliance (a slot), never a set entity, so the kind carries to
 * another house; its services and fields are those of that part's entity on
 * the device shown in the preview. One action is open at a time.
 */

type Props = {
  draft: ApplianceProfile;
  // The device the page section previews, drawn with the draft.
  preview: Appliance | null;
  states: HaEntityStateMap;
  onChange: (patch: Partial<ApplianceProfile>) => void;
};

/** The parts of the draft an action may call, with their entity on the device shown. */
function slotTargets(draft: ApplianceProfile, preview: Appliance | null): TargetOption[] {
  return Object.keys(draft.slots).flatMap((slot): TargetOption[] => {
    const entity = preview?.slots[slot]?.[0];
    if (entity && !isActionServiceAllowed(entity.domain, '')) return [];
    return [{ target: { slot }, entityId: entity?.entityId ?? null, label: entity ? `${slot} · ${entity.label} (${entity.domain})` : slot }];
  });
}

export function ActionsSection({ draft, preview, states, onChange }: Props) {
  const { t, locale } = useI18n();
  const text = useProfileText();
  const services = useHaServices();
  const [open, setOpen] = useState<string | null>(null);
  const actions = draft.actions ?? [];
  const targets = slotTargets(draft, preview);
  // No list left is no part of the profile, so a built-in one stays as shipped.
  const setActions = (next: ApplianceAction[]) => onChange({ actions: next.length > 0 ? next : undefined });
  const nameOf = (action: ApplianceAction) => text(action.label) || t('equipment.actions.untitled');

  const add = () => {
    const first = targets[0];
    const domain = first?.entityId ? domainOf(first.entityId) : null;
    const action: ApplianceAction = {
      id: newActionId(actions),
      label: { text: { [locale]: '' } },
      icon: 'zap',
      target: first?.target ?? { slot: 'primary' },
      service: (domain && servicesOf(services, domain)[0]) || '',
    };
    setActions([...actions, action]);
    setOpen(action.id);
  };

  if (targets.length === 0) return <p className="cx-pe-hint">{t('equipment.actions.noParts')}</p>;

  return (
    <>
      {actions.length === 0 ? <p className="cx-pe-hint">{t('equipment.actions.none')}</p> : null}
      <ol className="cx-pe-blocks">
        {actions.map((action, index) => (
          <li key={action.id} className="cx-pe-action-row">
            <div className="cx-pe-action-row__head">
              <span className="cx-pe-blocks__name">
                {nameOf(action)}
                <small>{`${action.service || '—'} · ${'slot' in action.target ? action.target.slot : action.target.entity}`}</small>
                <ActionRowNote action={action} entityId={'slot' in action.target ? preview?.slots[action.target.slot]?.[0]?.entityId ?? null : null} states={states} />
              </span>
              <button type="button" className="ui-button" aria-expanded={open === action.id} onClick={() => setOpen(open === action.id ? null : action.id)}>
                {open === action.id ? t('equipment.actions.edit.done') : t('equipment.actions.edit.open', { name: nameOf(action) })}
              </button>
              <RowActions
                name={nameOf(action)}
                index={index}
                count={actions.length}
                onMove={actions.length > 1 ? (to) => setActions(moved(actions, index, to)) : undefined}
                onRemove={() => setActions(actions.filter((entry) => entry.id !== action.id))}
              />
            </div>
            {open === action.id ? (
              <ActionEditor
                action={action}
                targets={targets}
                states={states}
                shownOn={preview?.name}
                onChange={(next) => setActions(actions.map((entry) => (entry.id === action.id ? next : entry)))}
              />
            ) : null}
          </li>
        ))}
      </ol>
      <button type="button" className="ui-button cx-eq-start" disabled={actions.length >= 12} onClick={add}>
        <Plus size={15} aria-hidden="true" />
        {t('equipment.actions.add')}
      </button>
    </>
  );
}
