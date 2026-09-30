import { useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { DetailSheet, Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { useDashboardSecurity } from '../../security/dashboardAccess';
import { useSensitiveActionGate } from '../../security/SensitiveActionGate';
import { setWidgetSecrets, setWidgetSecretsRemembered, useWidgetSecrets } from '../../services/widgetSecrets';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { describeTile } from '../home/tileModel';
import { DetailSection } from './DetailParts';
import { SelectField } from './DeviceParts';
import {
  ACTIVITY_ENTRY_OPTIONS,
  ACTIVITY_HOUR_OPTIONS,
  DEFAULT_ACTIVITY_ENTRIES,
  DEFAULT_ACTIVITY_HOURS,
  MAX_EXTRA_CODE_LENGTH,
  MAX_HA_CODE_LENGTH,
  batteryOptions,
  cardEntityOptions,
  clampActivityEntries,
  clampActivityHours,
  linkableOptions,
  linkedEntityIds,
  powerMeterOptions,
  withLinkedEntity,
  withoutLinkedEntity,
} from './cardSettingsModel';
import './detail.css';
import './cardSettings.css';

type UpdateWidget = (id: string, updater: (widget: Widget) => Widget) => void;

// A labelled control on its own row: the label above, the control full width,
// an optional line of help under it.
export function SettingField({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="cx-field">
      <label className="cx-field__label" htmlFor={id}>{label}</label>
      {children(id)}
      {hint ? <p className="cx-field__hint">{hint}</p> : null}
    </div>
  );
}

// An on/off setting with a line of explanation.
export function SettingSwitch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="cx-setting-switch">
      <span className="cx-setting-switch__text">
        <span className="cx-setting-switch__label">{label}</span>
        {hint ? <span className="cx-setting-switch__hint">{hint}</span> : null}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function storage() {
  return typeof window === 'undefined' ? undefined : window.localStorage;
}

// The codes of a lock or an alarm card. The controls moved here from the old
// builder; the gate, the checks and the storage are the same ones: codes stay
// in widgetSecrets, and they show only after the owner unlocked them.
function SecuritySection({ widget, onUpdateWidget }: { widget: Widget; onUpdateWidget: UpdateWidget }) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const gate = useSensitiveActionGate();
  const secrets = useWidgetSecrets(widget.id);
  const canManage = security.can('manage_security_config');

  if (!gate.isUnlocked) {
    if (!canManage) return null;
    return (
      <DetailSection title={t('cardSettings.security')}>
        <button
          type="button"
          className="cx-secondary-button cx-settings-unlock"
          onClick={() => {
            void gate.authorize({
              action: 'view_security_codes',
              capability: 'manage_security_config',
              title: t('cardSettings.unlockTitle'),
              description: t('cardSettings.unlockDescription'),
            });
          }}
        >
          {t('cardSettings.securityUnlock')}
        </button>
        <p className="cx-field__hint">{t('cardSettings.securityUnlockHint')}</p>
      </DetailSection>
    );
  }

  return (
    <DetailSection title={t('cardSettings.security')}>
      {widget.kind === 'alarm' ? (
        <>
          <SettingField label={t('cardSettings.alarmPin')} hint={t('cardSettings.alarmPinHint')}>
            {(id) => (
              <input
                id={id}
                className="cx-field__input"
                type="password"
                autoComplete="new-password"
                value={secrets.values.alarmUnlockCode ?? ''}
                onChange={(event) =>
                  setWidgetSecrets(widget.id, { alarmUnlockCode: event.target.value.slice(0, MAX_HA_CODE_LENGTH) }, storage())
                }
              />
            )}
          </SettingField>
          <SettingField label={t('cardSettings.extraCode')} hint={t('cardSettings.extraCodeHint')}>
            {(id) => (
              <input
                id={id}
                className="cx-field__input"
                type="password"
                autoComplete="new-password"
                placeholder={t('cardSettings.optional')}
                value={secrets.values.alarmLocalExtraCode ?? ''}
                onChange={(event) =>
                  setWidgetSecrets(widget.id, { alarmLocalExtraCode: event.target.value.slice(0, MAX_EXTRA_CODE_LENGTH) }, storage())
                }
              />
            )}
          </SettingField>
          <SettingSwitch
            label={t('cardSettings.deviceConfirm')}
            hint={t('cardSettings.deviceConfirmAlarmHint')}
            checked={widget.alarmRequireAuthToDisarm ?? false}
            onChange={(checked) => onUpdateWidget(widget.id, (current) => ({ ...current, alarmRequireAuthToDisarm: checked }))}
          />
        </>
      ) : (
        <>
          <SettingField label={t('cardSettings.lockCode')} hint={t('cardSettings.lockCodeHint')}>
            {(id) => (
              <input
                id={id}
                className="cx-field__input"
                type="password"
                autoComplete="new-password"
                value={secrets.values.lockCode ?? ''}
                onChange={(event) => setWidgetSecrets(widget.id, { lockCode: event.target.value.slice(0, MAX_HA_CODE_LENGTH) }, storage())}
              />
            )}
          </SettingField>
          <SettingSwitch
            label={t('cardSettings.deviceConfirm')}
            hint={t('cardSettings.deviceConfirmLockHint')}
            checked={widget.lockRequireAuthToUnlock ?? false}
            onChange={(checked) => onUpdateWidget(widget.id, (current) => ({ ...current, lockRequireAuthToUnlock: checked }))}
          />
        </>
      )}
      <SettingSwitch
        label={t('cardSettings.remember')}
        hint={t('cardSettings.rememberHint')}
        checked={secrets.rememberOnDevice}
        onChange={(checked) => setWidgetSecretsRemembered(widget.id, checked, storage())}
      />
    </DetailSection>
  );
}

// The entities a card shows next to its device in the detail.
function LinkedSection({ widget, states, onUpdateWidget }: { widget: Widget; states: MockEntityStateMap; onUpdateWidget: UpdateWidget }) {
  const { t } = useI18n();
  const linked = linkedEntityIds(widget);
  const options = linkableOptions(widget, states);
  const nameOf = (entityId: string) => {
    const raw = states[entityId]?.rawAttributes?.friendly_name;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : entityId;
  };

  return (
    <DetailSection title={t('cardSettings.linked')}>
      {linked.length > 0 ? (
        <ul className="cx-detail-list">
          {linked.map((entityId) => (
            <li key={entityId} className="cx-detail-list__row">
              <span className="cx-detail-list__label">{nameOf(entityId)}</span>
              <button
                type="button"
                className="cx-icon-button"
                onClick={() => onUpdateWidget(widget.id, (current) => withoutLinkedEntity(current, entityId))}
                aria-label={t('cardSettings.linkedRemove', { name: nameOf(entityId) })}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {options.length > 0 ? (
        <SettingField label={t('cardSettings.linkedAdd')} hint={t('cardSettings.linkedHint')}>
          {(id) => (
            <select
              id={id}
              className="cx-field__input"
              value=""
              onChange={(event) => {
                const entityId = event.target.value;
                if (entityId) onUpdateWidget(widget.id, (current) => withLinkedEntity(current, entityId));
              }}
            >
              <option value="">{t('cardSettings.linkedChoose')}</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
        </SettingField>
      ) : null}
    </DetailSection>
  );
}

type CardSettingsSheetProps = {
  widget: Widget;
  states: MockEntityStateMap;
  onUpdateWidget: UpdateWidget;
  onClose: () => void;
};

// One Home card's settings, opened from its row in edit mode: what it is
// called, which device it shows, and for a lock or an alarm how its codes and
// its recent activity work. Every change goes through the edit session, so it
// is saved, undone or discarded with the rest of the layout.
export function CardSettingsSheet({ widget, states, onUpdateWidget, onClose }: CardSettingsSheetProps) {
  const { t, formatNumber } = useI18n();
  const entity = states[widget.entityId];
  const presentation = describeTile(widget, entity, t, (value, options) => formatNumber(value, options));
  const haName = entity?.rawAttributes?.friendly_name;
  const isSecurityCard = widget.kind === 'lock' || widget.kind === 'alarm';
  const update = (patch: Partial<Widget>) => onUpdateWidget(widget.id, (current) => ({ ...current, ...patch }));
  const entries = widget.activityLogLimit ?? DEFAULT_ACTIVITY_ENTRIES;
  const hours = widget.activityLogHours ?? DEFAULT_ACTIVITY_HOURS;

  return (
    <DetailSheet
      open
      onClose={onClose}
      title={presentation.name}
      subtitle={t('cardSettings.subtitle')}
      icon={presentation.icon}
      tone={presentation.tone}
      closeLabel={t('cardSettings.close')}
    >
      <div className="cx-detail" data-testid="card-settings">
        <DetailSection title={t('cardSettings.section.card')}>
          <SettingField label={t('cardSettings.name')} hint={t('cardSettings.nameHint')}>
            {(id) => (
              <input
                id={id}
                className="cx-field__input"
                type="text"
                value={widget.title}
                placeholder={typeof haName === 'string' ? haName : widget.entityId}
                onChange={(event) => update({ title: event.target.value })}
              />
            )}
          </SettingField>
          <SettingField label={t('cardSettings.device')}>
            {(id) => (
              <select
                id={id}
                className="cx-field__input"
                value={widget.entityId}
                onChange={(event) => update({ entityId: event.target.value })}
              >
                {cardEntityOptions(widget, states).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
          </SettingField>
          {widget.kind === 'lock' ? (
            <SettingField label={t('cardSettings.battery')}>
              {(id) => (
                <EntitySelect
                  id={id}
                  value={widget.lockBatteryEntityId}
                  emptyLabel={t('cardSettings.batteryAuto')}
                  options={batteryOptions(states)}
                  onChange={(value) => update({ lockBatteryEntityId: value })}
                />
              )}
            </SettingField>
          ) : null}
          {widget.kind === 'switch' ? (
            <SettingField label={t('cardSettings.powerMeter')}>
              {(id) => (
                <EntitySelect
                  id={id}
                  value={widget.switchConsumptionEntityId}
                  emptyLabel={t('cardSettings.none')}
                  options={powerMeterOptions(states)}
                  onChange={(value) => update({ switchConsumptionEntityId: value })}
                />
              )}
            </SettingField>
          ) : null}
        </DetailSection>

        {isSecurityCard ? <SecuritySection widget={widget} onUpdateWidget={onUpdateWidget} /> : null}

        {isSecurityCard ? (
          <DetailSection title={t('cardSettings.activity')}>
            <div className="cx-detail-list">
              <div className="cx-detail-list__row">
                <span className="cx-detail-list__label">{t('cardSettings.activityEntries')}</span>
                <SelectField
                  label={t('cardSettings.activityEntries')}
                  value={String(entries)}
                  options={ACTIVITY_ENTRY_OPTIONS.map((count) => ({ value: String(count), label: formatNumber(count) }))}
                  onChange={(value) => update({ activityLogLimit: clampActivityEntries(Number(value)) })}
                />
              </div>
              <div className="cx-detail-list__row">
                <span className="cx-detail-list__label">{t('cardSettings.activityHours')}</span>
                <SelectField
                  label={t('cardSettings.activityHours')}
                  value={String(hours)}
                  options={ACTIVITY_HOUR_OPTIONS.map((count) => ({ value: String(count), label: t('cardSettings.hours', { count }) }))}
                  onChange={(value) => update({ activityLogHours: clampActivityHours(Number(value)) })}
                />
              </div>
            </div>
          </DetailSection>
        ) : null}

        <LinkedSection widget={widget} states={states} onUpdateWidget={onUpdateWidget} />
      </div>
    </DetailSheet>
  );
}

// An optional entity: the first choice means "none" or "automatic".
function EntitySelect({
  id,
  value,
  emptyLabel,
  options,
  onChange,
}: {
  id: string;
  value: string | undefined;
  emptyLabel: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string | undefined) => void;
}) {
  const current = value?.trim() ?? '';
  const known = current === '' || options.some((option) => option.value === current);
  return (
    <select id={id} className="cx-field__input" value={current} onChange={(event) => onChange(event.target.value || undefined)}>
      <option value="">{emptyLabel}</option>
      {known ? null : <option value={current}>{current}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
