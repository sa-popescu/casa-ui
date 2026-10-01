import { useId } from 'react';
import { ArrowDown, ArrowUp, Blinds, Lightbulb, Lock, Music, Sparkles, Thermometer, Trash2, type LucideIcon } from 'lucide-react';
import { SegmentedControl, Switch } from '../../compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import {
  HOUSE_MODE_ACTION_DOMAINS,
  HOUSE_MODE_HVAC_MODES,
  HOUSE_MODE_LIMITS,
  HOUSE_MODE_RUN_DOMAINS,
  HOUSE_MODE_SCOPES,
  type HouseModeAction,
  type HouseModeActionKind,
  type HouseModeHvacMode,
  type TargetedAction,
} from '../../../services/houseModes';
import { EntityPicker, NumberField, RoomChips, type EntityOption } from './HouseModeFields';
import { changeActionScope, houseModeActionIssue, toggleActionTarget } from './houseModesEditorModel';
import { HOUSE_MODE_HVAC_LABEL_KEYS, HOUSE_MODE_KIND_LABEL_KEYS, HOUSE_MODE_SCOPE_LABEL_KEYS } from './houseModeText';

export const HOUSE_MODE_KIND_ICONS: Record<HouseModeActionKind, LucideIcon> = {
  lights: Lightbulb,
  climate: Thermometer,
  covers: Blinds,
  media: Music,
  locks: Lock,
  run: Sparkles,
};

export type EntityOptionsByDomain = (domains: readonly string[]) => EntityOption[];

type ActionEditorProps = {
  action: HouseModeAction;
  index: number;
  count: number;
  areas: readonly HaArea[];
  entityOptions: EntityOptionsByDomain;
  onChange: (action: HouseModeAction) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
};

function TargetFields({
  action,
  areas,
  entityOptions,
  onChange,
}: {
  action: TargetedAction;
  areas: readonly HaArea[];
  entityOptions: EntityOptionsByDomain;
  onChange: (action: HouseModeAction) => void;
}) {
  const { t } = useI18n();
  const domain = HOUSE_MODE_ACTION_DOMAINS[action.kind];
  return (
    <>
      <SegmentedControl
        label={t('houseModes.field.where')}
        options={HOUSE_MODE_SCOPES.map((scope) => ({ value: scope, label: t(HOUSE_MODE_SCOPE_LABEL_KEYS[scope]) }))}
        value={action.scope}
        onChange={(scope) => onChange(changeActionScope(action, scope))}
      />
      {action.kind === 'climate' && action.scope !== 'entities' ? (
        <p className="hm-hint">{t('houseModes.field.climateRoomsHint')}</p>
      ) : null}
      {action.scope === 'areas' ? (
        <RoomChips areas={areas} selected={action.targets} onToggle={(areaId) => onChange(toggleActionTarget(action, areaId))} />
      ) : null}
      {action.scope === 'entities' ? (
        <EntityPicker
          label={t('houseModes.field.devices')}
          options={entityOptions([domain])}
          selected={action.targets}
          onAdd={(entityId) => onChange(toggleActionTarget(action, entityId))}
          onRemove={(entityId) => onChange(toggleActionTarget(action, entityId))}
        />
      ) : null}
    </>
  );
}

function ClimateFields({ action, onChange }: { action: Extract<HouseModeAction, { kind: 'climate' }>; onChange: (action: HouseModeAction) => void }) {
  const { t } = useI18n();
  const selectId = useId();
  const isOff = action.hvac_mode === 'off';
  return (
    <>
      <div className="hm-field">
        <label htmlFor={selectId} className="hm-label">{t('houseModes.field.hvacMode')}</label>
        <select
          id={selectId}
          className="ui-control hm-input"
          value={action.hvac_mode ?? ''}
          onChange={(event) => {
            const value = event.target.value === '' ? null : (event.target.value as HouseModeHvacMode);
            onChange({ ...action, hvac_mode: value, temperature: value === 'off' ? null : action.temperature });
          }}
        >
          <option value="">{t('houseModes.hvac.keep')}</option>
          {HOUSE_MODE_HVAC_MODES.map((mode) => (
            <option key={mode} value={mode}>{t(HOUSE_MODE_HVAC_LABEL_KEYS[mode])}</option>
          ))}
        </select>
      </div>
      {isOff ? null : (
        <div className="hm-toggle-row">
          <span className="hm-toggle-row__label">{t('houseModes.field.temperature')}</span>
          <Switch
            checked={action.temperature !== null}
            label={t('houseModes.field.temperature')}
            onChange={(checked) => onChange({ ...action, temperature: checked ? 21 : null })}
          />
        </div>
      )}
      {!isOff && action.temperature !== null ? (
        <NumberField
          label={t('houseModes.field.targetTemperature')}
          value={action.temperature}
          min={HOUSE_MODE_LIMITS.temperatureMin}
          max={HOUSE_MODE_LIMITS.temperatureMax}
          step={0.5}
          suffix="°"
          onChange={(temperature) => onChange({ ...action, temperature })}
        />
      ) : null}
    </>
  );
}

function KindFields({ action, areas, entityOptions, onChange }: Omit<ActionEditorProps, 'index' | 'count' | 'onMove' | 'onRemove'>) {
  const { t } = useI18n();
  switch (action.kind) {
    case 'run':
      return (
        <EntityPicker
          label={t('houseModes.field.sceneOrScript')}
          options={entityOptions(HOUSE_MODE_RUN_DOMAINS)}
          selected={action.entity ? [action.entity] : []}
          single
          onAdd={(entity) => onChange({ ...action, entity })}
          onRemove={() => onChange({ ...action, entity: '' })}
        />
      );
    case 'lights':
      return (
        <>
          <SegmentedControl
            label={t('houseModes.kind.lights')}
            options={[
              { value: 'on', label: t('houseModes.field.turnOn') },
              { value: 'off', label: t('houseModes.field.turnOff') },
            ]}
            value={action.power}
            onChange={(power) => onChange({ ...action, power, brightness: power === 'off' ? null : action.brightness })}
          />
          <TargetFields action={action} areas={areas} entityOptions={entityOptions} onChange={onChange} />
          {action.power === 'on' ? (
            <>
              <div className="hm-toggle-row">
                <span className="hm-toggle-row__label">{t('houseModes.field.brightness')}</span>
                <Switch
                  checked={action.brightness !== null}
                  label={t('houseModes.field.brightness')}
                  onChange={(checked) => onChange({ ...action, brightness: checked ? 60 : null })}
                />
              </div>
              {action.brightness !== null ? (
                <NumberField
                  label={t('houseModes.field.brightnessLevel')}
                  value={action.brightness}
                  min={1}
                  max={100}
                  suffix="%"
                  onChange={(brightness) => onChange({ ...action, brightness })}
                />
              ) : null}
            </>
          ) : null}
        </>
      );
    case 'climate':
      return (
        <>
          <TargetFields action={action} areas={areas} entityOptions={entityOptions} onChange={onChange} />
          <ClimateFields action={action} onChange={onChange} />
        </>
      );
    case 'covers':
      return (
        <>
          <SegmentedControl
            label={t('houseModes.kind.covers')}
            options={[
              { value: 'open', label: t('houseModes.field.open') },
              { value: 'close', label: t('houseModes.field.close') },
            ]}
            value={action.position}
            onChange={(position) => onChange({ ...action, position })}
          />
          <TargetFields action={action} areas={areas} entityOptions={entityOptions} onChange={onChange} />
        </>
      );
    case 'media':
      return (
        <>
          <SegmentedControl
            label={t('houseModes.kind.media')}
            options={[
              { value: 'pause', label: t('houseModes.field.pause') },
              { value: 'turn_off', label: t('houseModes.field.mediaOff') },
            ]}
            value={action.command}
            onChange={(command) => onChange({ ...action, command })}
          />
          <TargetFields action={action} areas={areas} entityOptions={entityOptions} onChange={onChange} />
        </>
      );
    case 'locks':
      // Modes only lock; unlocking stays on the lock tiles, behind the PIN or passkey.
      return (
        <>
          <p className="hm-hint">{t('houseModes.field.lockOnly')}</p>
          {action.command === 'unlock' ? (
            <button type="button" className="ui-button hm-switch-lock" onClick={() => onChange({ ...action, command: 'lock' })}>
              {t('houseModes.field.switchToLock')}
            </button>
          ) : null}
          <TargetFields action={action} areas={areas} entityOptions={entityOptions} onChange={onChange} />
        </>
      );
    default:
      return null;
  }
}

/** One action of a mode: what it does, where, and its place in the list. */
export function HouseModeActionEditor(props: ActionEditorProps) {
  const { t } = useI18n();
  const { action, index, count, onMove, onRemove } = props;
  const Icon = HOUSE_MODE_KIND_ICONS[action.kind];
  const title = t(HOUSE_MODE_KIND_LABEL_KEYS[action.kind]);
  const issue = houseModeActionIssue(action);
  const headingId = useId();
  return (
    <li className="hm-action" aria-labelledby={headingId}>
      <div className="hm-action__header">
        <span className="hm-action__icon" aria-hidden="true">
          <Icon size={16} strokeWidth={2} />
        </span>
        <h4 id={headingId} className="hm-action__title">{title}</h4>
        <span className="hm-action__controls">
          <button
            type="button"
            className="hm-icon-button"
            disabled={index === 0}
            aria-label={t('houseModes.action.moveUp', { name: title, position: index + 1 })}
            onClick={() => onMove(-1)}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hm-icon-button"
            disabled={index === count - 1}
            aria-label={t('houseModes.action.moveDown', { name: title, position: index + 1 })}
            onClick={() => onMove(1)}
          >
            <ArrowDown size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hm-icon-button"
            aria-label={t('houseModes.action.remove', { name: title, position: index + 1 })}
            onClick={onRemove}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="hm-action__body">
        <KindFields {...props} />
        {issue ? <p className="hm-hint hm-hint--warning">{t(issue)}</p> : null}
      </div>
    </li>
  );
}
