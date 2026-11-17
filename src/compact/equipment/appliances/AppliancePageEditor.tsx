import { useState } from 'react';
import { EyeOff, Pin } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { useHaApi, useHaServices } from '../../shell/HaApiContext';
import { actionProblem, blocksSave } from '../actions/actionModel';
import type { DeviceEdits, EntityGroup } from '../profiles/deviceEdits';
import type { ReplacedDates } from '../consumables/consumableModel';
import { forgetRemovedConsumables } from '../consumables/forgetRemoved';
import type { ApplianceAction, Consumable, StatusLine } from '../profiles/profileTypes';
import { RowActions, moved } from '../profileEditor/editorParts';
import type { Appliance, ApplianceEntity } from './applianceModel';
import { DeviceActionsEditor } from './DeviceActionsEditor';
import { DeviceConsumablesEditor } from './DeviceConsumablesEditor';
import { DeviceStatusEditor } from './DeviceStatusEditor';

/**
 * "Edit page" on one appliance, for administrators: another name for a
 * control or a reading, entities left off the page, a few pinned on top in
 * a chosen order, an entity moved to another group. It changes how Casa UI
 * shows this one device and nothing in Home Assistant; "Back to the kind's
 * page" drops every change. Nothing is saved until Save.
 *
 * The device's actions are part of its page too (DeviceActionsEditor): the
 * kind's ones it leaves out and its own, written back with the rest. One of
 * its own without a label or a service stops the save (it would not read
 * back); one Home Assistant would not take now says so in its row. So is the
 * line under its name (DeviceStatusEditor): its kind's, or one of its own,
 * and its consumables (DeviceConsumablesEditor), where one of its own without
 * a name stops the save too.
 */

export type PageEdits = Pick<DeviceEdits, 'names' | 'hidden' | 'pinned' | 'groups' | 'hiddenActions' | 'actions' | 'status' | 'hiddenConsumables' | 'consumables'>;

type Draft = {
  names: Record<string, string>;
  hidden: string[];
  pinned: string[];
  groups: Record<string, EntityGroup>;
  hiddenActions: string[];
  actions: ApplianceAction[];
  status?: StatusLine;
  hiddenConsumables: string[];
  consumables: Consumable[];
};

const GROUPS: readonly EntityGroup[] = ['control', 'config', 'diagnostic'];
const GROUP_TITLES: Record<EntityGroup, TranslationKey> = {
  control: 'equipment.page.group.control',
  config: 'equipment.page.group.config',
  diagnostic: 'equipment.page.group.diagnostic',
};
const groupOf = (category: ApplianceEntity['category']): EntityGroup => category ?? 'control';

function draftOf(appliance: Appliance, stored: DeviceEdits | undefined): Draft {
  const draft: Draft = {
    names: {},
    hidden: [],
    pinned: appliance.pinned.map((entity) => entity.entityId),
    groups: {},
    // As stored: one whose target is away for now is kept, not dropped.
    hiddenActions: stored?.hiddenActions ?? [],
    actions: stored?.actions ?? [],
    ...(stored?.status ? { status: stored.status } : {}),
    hiddenConsumables: stored?.hiddenConsumables ?? [],
    consumables: stored?.consumables ?? [],
  };
  appliance.entities.forEach((entity) => {
    if (entity.label !== entity.defaultLabel) draft.names[entity.entityId] = entity.label;
    if (entity.pageHidden) draft.hidden.push(entity.entityId);
    if (entity.category !== entity.defaultCategory) draft.groups[entity.entityId] = groupOf(entity.category);
  });
  return draft;
}

/** What is stored for the draft: only what differs from the kind's page. */
export function pageEditsOf(draft: Draft, entities: readonly ApplianceEntity[]): PageEdits {
  const known = new Map(entities.map((entity) => [entity.entityId, entity] as const));
  const names = Object.fromEntries(
    Object.entries(draft.names).flatMap(([entityId, name]) => {
      const entity = known.get(entityId);
      const trimmed = name.trim();
      return entity && trimmed && trimmed !== entity.defaultLabel ? [[entityId, trimmed]] : [];
    }),
  );
  const groups = Object.fromEntries(
    Object.entries(draft.groups).filter(([entityId, group]) => {
      const entity = known.get(entityId);
      return entity !== undefined && group !== groupOf(entity.defaultCategory);
    }),
  );
  const hidden = draft.hidden.filter((entityId) => known.has(entityId));
  const pinned = draft.pinned.filter((entityId) => known.has(entityId) && !hidden.includes(entityId));
  return {
    ...(Object.keys(names).length > 0 ? { names } : {}),
    ...(hidden.length > 0 ? { hidden } : {}),
    ...(pinned.length > 0 ? { pinned } : {}),
    ...(Object.keys(groups).length > 0 ? { groups } : {}),
    ...(draft.hiddenActions.length > 0 ? { hiddenActions: draft.hiddenActions } : {}),
    ...(draft.actions.length > 0 ? { actions: draft.actions } : {}),
    ...(draft.status ? { status: draft.status } : {}),
    ...(draft.hiddenConsumables.length > 0 ? { hiddenConsumables: draft.hiddenConsumables } : {}),
    ...(draft.consumables.length > 0 ? { consumables: draft.consumables } : {}),
  };
}

type Props = {
  appliance: Appliance;
  states: HaEntityStateMap;
  // What is stored for this device now.
  stored?: DeviceEdits;
  // When its consumables were last replaced, from the integration's sensor.
  consumableDates?: ReplacedDates;
  onSave: (page: PageEdits) => Promise<boolean>;
  onClose: () => void;
};

export function AppliancePageEditor({ appliance, states, stored, consumableDates = {}, onSave, onClose }: Props) {
  const { t } = useI18n();
  const services = useHaServices();
  const callApi = useHaApi()?.callApi;
  const [draft, setDraft] = useState(() => draftOf(appliance, stored));
  const actionsUnfinished = draft.actions.some((action) => blocksSave(actionProblem(action, 'entity' in action.target ? action.target.entity : null, services, states)));
  const consumablesUnfinished = draft.consumables.some((consumable) => !Object.values('text' in consumable.label ? consumable.label.text : {}).some((value) => value?.trim()));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // What Home Assistant itself hides stays out of reach here too.
  const entities = appliance.entities.filter((entity) => !entity.hidden);
  const byId = new Map(entities.map((entity) => [entity.entityId, entity] as const));
  const shownName = (entity: ApplianceEntity) => draft.names[entity.entityId]?.trim() || entity.defaultLabel;
  const groupNow = (entity: ApplianceEntity) => draft.groups[entity.entityId] ?? groupOf(entity.defaultCategory);
  const toggle = (list: 'hidden' | 'pinned', entityId: string) =>
    setDraft((current) => {
      const has = current[list].includes(entityId);
      const next = has ? current[list].filter((id) => id !== entityId) : [...current[list], entityId];
      const other = list === 'hidden' ? 'pinned' : 'hidden';
      // On top or off the page, not both.
      return { ...current, [list]: next, [other]: has ? current[other] : current[other].filter((id) => id !== entityId) };
    });
  const save = async (page: PageEdits) => {
    setSaving(true);
    setFailed(false);
    const ok = await onSave(page);
    setSaving(false);
    if (ok) {
      // Its own consumables taken off: their dates are dropped.
      const kept = new Set((page.consumables ?? []).map((consumable) => consumable.id));
      const removed = new Set((stored?.consumables ?? []).map((consumable) => consumable.id).filter((id) => !kept.has(id)));
      void forgetRemovedConsumables(callApi, consumableDates, removed, new Set([appliance.id]));
      onClose();
    }
    else setFailed(true);
  };
  const pinned = draft.pinned.flatMap((entityId) => byId.get(entityId) ?? []);
  const changed = Object.keys(pageEditsOf(draft, entities)).length > 0;

  return (
    <div className="cx-pe" data-testid="appliance-page-editor">
      <section className="cx-eq-panel">
        <h2 className="cx-eq-panel__title">{t('equipment.page.editing', { name: appliance.name })}</h2>
        <p className="cx-pe-hint">{t('equipment.page.hint')}</p>
      </section>

      <DeviceStatusEditor
        appliance={appliance}
        states={states}
        status={draft.status}
        onChange={(status) =>
          setDraft((current) => {
            const { status: _previous, ...rest } = current;
            return status ? { ...rest, status } : rest;
          })
        }
      />

      {pinned.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.page.pinned')}</h2>
          <ol className="cx-pe-blocks">
            {pinned.map((entity, index) => (
              <li key={entity.entityId}>
                <span className="cx-pe-blocks__name">{shownName(entity)}</span>
                <RowActions
                  name={shownName(entity)}
                  index={index}
                  count={pinned.length}
                  onMove={pinned.length > 1 ? (to) => setDraft((current) => ({ ...current, pinned: moved(pinned.map((entry) => entry.entityId), index, to) })) : undefined}
                  onRemove={() => toggle('pinned', entity.entityId)}
                />
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {GROUPS.map((group) => {
        const rows = entities.filter((entity) => groupNow(entity) === group);
        if (rows.length === 0) return null;
        return (
          <section key={group} className="cx-eq-panel">
            <h2 className="cx-eq-panel__title">{t(GROUP_TITLES[group])}</h2>
            <ul className="cx-pe-entities">
              {rows.map((entity) => {
                const isHidden = draft.hidden.includes(entity.entityId);
                const isPinned = draft.pinned.includes(entity.entityId);
                return (
                  <li key={entity.entityId} data-hidden={isHidden ? '' : undefined}>
                    <input
                      className="cx-pe-input"
                      aria-label={t('equipment.page.nameOf', { name: entity.defaultLabel })}
                      placeholder={entity.defaultLabel}
                      value={draft.names[entity.entityId] ?? ''}
                      maxLength={80}
                      onChange={(event) => setDraft((current) => ({ ...current, names: { ...current.names, [entity.entityId]: event.target.value } }))}
                    />
                    <select
                      className="cx-pe-input cx-pe-entities__group"
                      aria-label={t('equipment.page.groupOf', { name: shownName(entity) })}
                      value={group}
                      onChange={(event) => setDraft((current) => ({ ...current, groups: { ...current.groups, [entity.entityId]: event.target.value as EntityGroup } }))}
                    >
                      {GROUPS.map((option) => (
                        <option key={option} value={option}>{t(GROUP_TITLES[option])}</option>
                      ))}
                    </select>
                    <span className="cx-pe-row-actions">
                      <button type="button" className="cx-pe-icon" aria-pressed={isPinned} aria-label={t('equipment.page.pin', { name: shownName(entity) })} title={t('equipment.page.pin', { name: shownName(entity) })} onClick={() => toggle('pinned', entity.entityId)}>
                        <Pin size={16} aria-hidden="true" />
                      </button>
                      <button type="button" className="cx-pe-icon" aria-pressed={isHidden} aria-label={t('equipment.page.hide', { name: shownName(entity) })} title={t('equipment.page.hide', { name: shownName(entity) })} onClick={() => toggle('hidden', entity.entityId)}>
                        <EyeOff size={16} aria-hidden="true" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <DeviceConsumablesEditor
        appliance={appliance}
        states={states}
        dates={consumableDates}
        hidden={draft.hiddenConsumables}
        consumables={draft.consumables}
        onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
      />

      <DeviceActionsEditor
        appliance={appliance}
        states={states}
        hiddenActions={draft.hiddenActions}
        actions={draft.actions}
        onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
      />

      <div className="cx-pe-savebar">
        {failed ? <p className="cx-eq-error" role="alert">{t('equipment.appliances.saveFailed')}</p> : null}
        {actionsUnfinished ? <p className="cx-eq-warning" role="status">{t('equipment.page.actions.unfinished')}</p> : null}
        {consumablesUnfinished ? <p className="cx-eq-warning" role="status">{t('equipment.page.consumables.unfinished')}</p> : null}
        <div className="cx-pe-savebar__row">
          <button type="button" className="ui-button" disabled={saving || !changed} onClick={() => void save({})}>{t('equipment.page.reset')}</button>
          <span className="cx-pe-savebar__state" />
          <button type="button" className="ui-button" disabled={saving} onClick={onClose}>{t('equipment.cancel')}</button>
          <button type="button" className="cx-eq-primary" disabled={saving || actionsUnfinished || consumablesUnfinished} onClick={() => void save(pageEditsOf(draft, entities))}>
            {t(saving ? 'equipment.types.saving' : 'equipment.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
