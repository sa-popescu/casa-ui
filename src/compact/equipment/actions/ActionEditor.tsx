import { useId } from 'react';
import { Check } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { useHaServices } from '../../shell/HaApiContext';
import { useProfileText } from '../appliances/useProfileText';
import { ICON_NAMES } from '../profiles/profileCatalogue';
import type { ActionTarget, ApplianceAction } from '../profiles/profileTypes';
import { Field } from '../profileEditor/editorParts';
import { useEditedText } from '../profileEditor/IdentitySection';
import {
  HOUSE_TARGET_SERVICES,
  actionCall,
  actionProblem,
  checkActionData,
  domainOf,
  fieldsSourceOf,
  hasService,
  needsConfirmation,
  serviceFields,
  serviceName,
  servicesOf,
} from './actionModel';
import { ServiceFields } from './ServiceFields';

/**
 * One action being edited, on a kind or on one device: its label and icon,
 * what it calls, the service and its fields as Home Assistant describes them,
 * who may press it and whether it asks first, then the very call it makes
 * and whether Home Assistant would take it. Nothing is saved from here: the
 * page around it saves.
 */

export type TargetOption = {
  // What is stored.
  target: ActionTarget;
  label: string;
  // The entity it is now (a kind's part on the device shown), for its
  // services and limits; null when there is none to look at.
  entityId: string | null;
  // A script, a scene or a button of the house.
  house?: boolean;
};

export const targetKey = (target: ActionTarget) => ('slot' in target ? `slot:${target.slot}` : `entity:${target.entity}`);

type Props = {
  action: ApplianceAction;
  targets: readonly TargetOption[];
  states: HaEntityStateMap;
  // The appliance the call is shown on.
  shownOn?: string;
  onChange: (next: ApplianceAction) => void;
};

const offeredServices = (services: ReturnType<typeof useHaServices>, option: TargetOption | undefined) => {
  if (!option?.entityId) return [];
  const domain = domainOf(option.entityId);
  const fixed = option.house ? HOUSE_TARGET_SERVICES.get(domain) : undefined;
  return fixed ? [fixed] : servicesOf(services, domain);
};

const shown = (value: unknown) => (typeof value === 'object' ? JSON.stringify(value) : String(value));

/**
 * Under an action's name in a list: that Home Assistant would not take it
 * now, without opening it. Nothing while it is fine or cannot be told yet.
 */
export function ActionRowNote({ action, entityId, states }: { action: ApplianceAction; entityId: string | null; states: HaEntityStateMap }) {
  const { t } = useI18n();
  const services = useHaServices();
  const problem = actionProblem(action, entityId, services, states);
  if (problem !== 'serviceGone' && problem !== 'data') return null;
  return <small className="cx-pe-blocks__warning">{t(problem === 'data' ? 'equipment.actions.reason.dataChanged' : 'equipment.actions.reason.serviceMissing')}</small>;
}

export function ActionEditor({ action, targets, states, shownOn, onChange }: Props) {
  const { t } = useI18n();
  const text = useProfileText();
  const edited = useEditedText();
  const services = useHaServices();
  const radioName = useId();
  const current = targets.find((option) => targetKey(option.target) === targetKey(action.target));
  const entityId = current?.entityId ?? null;
  const domain = entityId ? domainOf(entityId) : null;
  const choices = offeredServices(services, current);
  const source = entityId ? fieldsSourceOf(entityId, action.service) : null;
  const fields = source && services && domain && hasService(services, domain, action.service) ? serviceFields(services, source.domain, source.service, states[entityId!]) : null;
  const problem = fields ? checkActionData(fields, action.data) : null;
  const resolved = entityId ? { action, source: 'device' as const, entityId } : null;
  const alwaysAsks = resolved ? needsConfirmation({ ...resolved, action: { ...action, confirm: false } }) : false;
  const own = targets.filter((option) => !option.house);
  const house = targets.filter((option) => option.house);
  const group = current?.house ? house : own;

  const set = (patch: Partial<ApplianceAction>) => {
    const next: Record<string, unknown> = { ...action, ...patch };
    Object.keys(patch).forEach((key) => next[key] === undefined && delete next[key]);
    onChange(next as ApplianceAction);
  };
  const pickTarget = (option: TargetOption | undefined) => {
    if (!option) return;
    const nextDomain = option.entityId ? domainOf(option.entityId) : null;
    const offered = offeredServices(services, option);
    // Another kind of entity takes other services and other fields.
    const keep = nextDomain === domain && offered.includes(action.service);
    set({ target: option.target, service: keep ? action.service : offered[0] ?? action.service, data: keep ? action.data : undefined });
  };
  const fieldName = (key: string) => fields?.find((field) => field.key === key)?.name ?? key;

  return (
    <div className="cx-pe-action">
      <div className="cx-pe-grid">
        <Field label={t('equipment.actions.edit.label')} hint={t('equipment.types.identity.nameHint')}>
          {(id) => <input id={id} className="cx-pe-input" maxLength={40} value={text(action.label)} onChange={(event) => set({ label: edited(action.label, event.target.value) })} />}
        </Field>
        <Field label={t('equipment.types.identity.icon')}>
          {(id) => (
            <select id={id} className="cx-pe-input" value={action.icon} onChange={(event) => set({ icon: event.target.value })}>
              {ICON_NAMES.map((name) => (
                <option key={name} value={name}>{t(`equipment.types.icon.${name}` as TranslationKey)}</option>
              ))}
            </select>
          )}
        </Field>
      </div>

      {house.length > 0 ? (
        <fieldset className="cx-pe-fieldset">
          <legend className="cx-pe-field__label">{t('equipment.actions.edit.calls')}</legend>
          <label className="cx-pe-check">
            <input type="radio" name={radioName} checked={!current?.house} disabled={own.length === 0} onChange={() => pickTarget(own[0])} />
            {t('equipment.actions.edit.callsOwn')}
          </label>
          <label className="cx-pe-check">
            <input type="radio" name={radioName} checked={Boolean(current?.house)} onChange={() => pickTarget(house[0])} />
            {t('equipment.actions.edit.callsHouse')}
          </label>
        </fieldset>
      ) : null}

      <div className="cx-pe-grid">
        <Field
          label={t('slot' in action.target ? 'equipment.actions.edit.part' : 'equipment.actions.edit.what')}
          hint={'slot' in action.target ? t('equipment.actions.edit.partHint') : undefined}
        >
          {(id) => (
            <select id={id} className="cx-pe-input" value={targetKey(action.target)} onChange={(event) => pickTarget(targets.find((option) => targetKey(option.target) === event.target.value))}>
              {current ? null : (
                <option value={targetKey(action.target)}>
                  {t('equipment.actions.edit.missingTarget', { name: 'slot' in action.target ? action.target.slot : action.target.entity })}
                </option>
              )}
              {group.map((option) => (
                <option key={targetKey(option.target)} value={targetKey(option.target)}>{option.label}</option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t('equipment.actions.edit.service')}
          hint={current?.house ? t('equipment.actions.edit.houseServiceHint') : domain ? t('equipment.actions.edit.serviceHint', { domain }) : t('equipment.actions.edit.noDevice')}
        >
          {(id) => (
            <select id={id} className="cx-pe-input" value={action.service} disabled={Boolean(current?.house)} onChange={(event) => set({ service: event.target.value, data: undefined })}>
              {choices.includes(action.service) ? null : <option value={action.service}>{action.service || '—'}</option>}
              {choices.map((service) => (
                <option key={service} value={service}>{domain ? `${serviceName(services, domain, service)} · ${domain}.${service}` : service}</option>
              ))}
            </select>
          )}
        </Field>
      </div>

      {fields ? (
        <div className="cx-pe-action__fields">
          <h4 className="cx-pe-subtitle">{t('equipment.actions.edit.fields')}</h4>
          <ServiceFields fields={fields} data={action.data} onChange={(data) => set({ data })} />
        </div>
      ) : null}

      <fieldset className="cx-pe-fieldset">
        <legend className="cx-pe-field__label">{t('equipment.actions.edit.who')}</legend>
        <label className="cx-pe-check">
          <input type="radio" name={`${radioName}-who`} checked={action.who !== 'admins'} onChange={() => set({ who: undefined })} />
          {t('equipment.actions.edit.everyone')}
        </label>
        <label className="cx-pe-check">
          <input type="radio" name={`${radioName}-who`} checked={action.who === 'admins'} onChange={() => set({ who: 'admins' })} />
          {t('equipment.actions.adminsOnly')}
        </label>
      </fieldset>
      <label className="cx-pe-check">
        <input type="checkbox" checked={alwaysAsks || action.confirm === true} disabled={alwaysAsks} onChange={(event) => set({ confirm: event.target.checked ? true : undefined })} />
        {t('equipment.actions.edit.confirm')}
      </label>
      {alwaysAsks ? <p className="cx-pe-hint">{t('equipment.actions.edit.alwaysAsks')}</p> : null}

      {resolved ? (
        <div className="cx-pe-field">
          <span className="cx-pe-field__label">{shownOn ? t('equipment.actions.edit.sends', { name: shownOn }) : t('equipment.actions.edit.sendsHere')}</span>
          <pre className="cx-pe-call">
            {(() => {
              const call = actionCall(resolved);
              return [`${call.domain}.${call.service}`, ...Object.entries(call.data).map(([key, value]) => `${key}: ${shown(value)}`)].join('\n');
            })()}
          </pre>
          {!services ? (
            <p className="cx-pe-hint" role="status">{t('equipment.actions.edit.checking')}</p>
          ) : !fields ? (
            <p className="cx-eq-warning" role="status">{t('equipment.actions.reason.serviceMissing')}</p>
          ) : problem ? (
            <p className="cx-eq-warning" role="status">{t(`equipment.actions.edit.problem.${problem.problem}` as TranslationKey, { name: fieldName(problem.key) })}</p>
          ) : (
            <p className="cx-pe-ok" role="status">
              <Check size={15} aria-hidden="true" />
              {t('equipment.actions.edit.checked')}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
