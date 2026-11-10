import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Switch } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityState, HaEntityStateMap } from '../../../types/ha';
import { ChoiceRow, RangeField, humanizeOption, optionLabel } from '../../detail/DetailParts';
import { publishToast } from '../../shell/toastBus';
import type { ApplianceEntity } from './applianceModel';

/**
 * The plain controls an appliance page uses for any entity: a switch, a
 * number, a choice, a button, a lock, a reading. A profile (the AC, the litter
 * box) draws its main parts itself and hands the rest to these, so nothing
 * Home Assistant knows about the appliance is out of reach.
 */

export type ServiceCaller = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
export type RunService = (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;

/** A service call that says so when Home Assistant did not carry it out. */
export function useRunService(callService: ServiceCaller): RunService {
  const { t } = useI18n();
  return useCallback(
    async (domain, service, data) => {
      let ok = false;
      try {
        ok = await callService(domain, service, data);
      } catch (error) {
        console.error('[CasaUI:equipment] service call failed', { domain, service, error });
        ok = false;
      }
      if (!ok) {
        publishToast({
          tone: 'failure',
          title: t('equipment.command.failed'),
          dedupeKey: `equipment-failed-${domain}.${service}`,
          group: 'equipment-command',
        });
      }
      return ok;
    },
    [callService, t],
  );
}

// Changes that are hard to take back or upset the appliance (calibrating,
// emptying, restarting): asked again before they are sent.
const SENSITIVE_BUTTON = /calibrat|reset|empty|format|reboot|restart|factory|terminate/i;
const SENSITIVE_NUMBER = /sensitivity|calibrat|protection|threshold/i;

export function isSensitive(entity: ApplianceEntity) {
  const text = `${entity.originalName} ${entity.entityId}`;
  if (entity.domain === 'button') return entity.deviceClass === 'restart' || entity.deviceClass === 'update' || SENSITIVE_BUTTON.test(text);
  if (entity.domain === 'number') return SENSITIVE_NUMBER.test(text);
  return false;
}

export function isOff(state: string | undefined) {
  return state === undefined || state === 'off' || state === 'unavailable' || state === 'unknown';
}

export function numberAttr(state: HaEntityState | undefined, key: string) {
  const raw = state?.rawAttributes?.[key];
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

export function stringAttr(state: HaEntityState | undefined, key: string) {
  const raw = state?.rawAttributes?.[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function listAttr(state: HaEntityState | undefined, key: string) {
  const raw = state?.rawAttributes?.[key];
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

function decimalsOf(step: number) {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : Math.min(3, text.length - dot - 1);
}

/** A number as the page shows it: the step's decimals, then the unit. */
export function useFormatValue() {
  const { formatNumber } = useI18n();
  return useCallback(
    (value: number, unit?: string, step = 1) => {
      const text = formatNumber(value, { maximumFractionDigits: decimalsOf(step), minimumFractionDigits: 0 });
      // "25°" and "55%" sit on the number; the other units after a space.
      if (unit === '°' || unit === '%') return `${text}${unit}`;
      return unit ? `${text} ${unit}` : text;
    },
    [formatNumber],
  );
}

const BINARY_KEYS: Record<string, [TranslationKey, TranslationKey]> = {
  problem: ['equipment.binary.problem.on', 'equipment.binary.problem.off'],
  door: ['equipment.binary.door.on', 'equipment.binary.door.off'],
  connectivity: ['equipment.binary.connectivity.on', 'equipment.binary.connectivity.off'],
};

/** What a reading says, in words: a number with its unit, a time, an option. */
export function useReading() {
  const { t, formatDate } = useI18n();
  const format = useFormatValue();
  return useCallback(
    (entity: ApplianceEntity, state: HaEntityState | undefined): string => {
      if (!state || state.state === 'unavailable') return t('equipment.value.unavailable');
      if (state.state === 'unknown' || state.state === '') return t('equipment.value.unknown');
      const deviceClass = entity.deviceClass ?? stringAttr(state, 'device_class');
      if (entity.domain === 'binary_sensor') {
        const keys = deviceClass ? BINARY_KEYS[deviceClass] : undefined;
        if (keys) return t(state.state === 'on' ? keys[0] : keys[1]);
        return t(state.state === 'on' ? 'equipment.state.on' : 'equipment.state.off');
      }
      if (entity.domain === 'event' || deviceClass === 'timestamp') {
        const at = Date.parse(state.state);
        if (!Number.isFinite(at)) return state.state;
        const type = stringAttr(state, 'event_type');
        const when = formatDate(at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return entity.domain === 'event' && type ? `${humanizeOption(type)} · ${when}` : when;
      }
      if (entity.domain === 'update') {
        const installed = stringAttr(state, 'installed_version');
        const latest = stringAttr(state, 'latest_version');
        if (state.state === 'on' && latest) return t('equipment.value.updateAvailable', { version: latest });
        return installed ? t('equipment.value.upToDate', { version: installed }) : t('equipment.value.unknown');
      }
      const numeric = Number(state.state);
      const unit = stringAttr(state, 'unit_of_measurement');
      if (state.state.trim() !== '' && Number.isFinite(numeric)) return format(numeric, unit, numeric % 1 === 0 ? 1 : 0.1);
      return optionLabel(state.state, t);
    },
    [format, formatDate, t],
  );
}

// ── Rows ───────────────────────────────────────────────────────────────────

export function ControlRow({
  title,
  description,
  value,
  stacked = false,
  children,
}: {
  title: string;
  description?: string;
  value?: string;
  stacked?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className={`cx-eq-row${stacked ? ' cx-eq-row--stacked' : ''}`}>
      <span className="cx-eq-row__text">
        <span>{title}</span>
        {description ? <span className="cx-eq-muted">{description}</span> : null}
      </span>
      {value !== undefined ? <span className="cx-eq-row__value">{value}</span> : null}
      {children ? <span className="cx-eq-row__control">{children}</span> : null}
    </li>
  );
}

/** A change asked again before it is sent, in place of the control. */
export function ConfirmBar({ text, confirmLabel, onConfirm, onCancel }: { text: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="cx-eq-confirm" role="alert">
      <span>{text}</span>
      <button type="button" className="ui-button ui-button-danger" onClick={onConfirm}>{confirmLabel}</button>
      <button type="button" className="ui-button" onClick={onCancel}>{t('equipment.cancel')}</button>
    </div>
  );
}

/** A button that runs at once, or after a confirmation for a sensitive one. */
export function ActionButton({
  label,
  confirmText,
  icon,
  disabled = false,
  onRun,
}: {
  label: string;
  confirmText?: string;
  icon?: ReactNode;
  disabled?: boolean;
  onRun: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (asking && confirmText) {
    return (
      <ConfirmBar
        text={confirmText}
        confirmLabel={label}
        onConfirm={() => {
          setAsking(false);
          onRun();
        }}
        onCancel={() => setAsking(false)}
      />
    );
  }
  return (
    <button type="button" className="ui-button" disabled={disabled} onClick={() => (confirmText ? setAsking(true) : onRun())}>
      {icon}
      {label}
    </button>
  );
}

/**
 * A number entity: a slider for a short range, −/+ around the value for a
 * few steps, a field for a long range (minutes up to 65536). A sensitive one
 * asks before it is changed.
 */
export function NumberControl({
  entity,
  state,
  run,
  label,
  description,
  format: formatOverride,
}: {
  entity: ApplianceEntity;
  state: HaEntityState | undefined;
  run: RunService;
  label?: string;
  description?: string;
  format?: (value: number) => string;
}) {
  const { t } = useI18n();
  const formatValue = useFormatValue();
  const min = numberAttr(state, 'min') ?? 0;
  const max = numberAttr(state, 'max') ?? 100;
  const step = numberAttr(state, 'step') ?? 1;
  const unit = stringAttr(state, 'unit_of_measurement');
  const current = Number(state?.state);
  const known = Number.isFinite(current);
  const format = formatOverride ?? ((value: number) => formatValue(value, unit, step));
  const [pending, setPending] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const title = label ?? entity.label;
  const unavailable = !state || state.state === 'unavailable';
  const sensitive = isSensitive(entity);
  useEffect(() => setDraft(known ? String(current) : ''), [current, known]);

  const send = (value: number) => {
    const clamped = Math.min(max, Math.max(min, Math.round(value / step) * step));
    const rounded = Number(clamped.toFixed(decimalsOf(step)));
    if (sensitive) setPending(rounded);
    else void run('number', 'set_value', { entity_id: entity.entityId, value: rounded });
  };

  const steps = (max - min) / step;
  const mode = stringAttr(state, 'mode');
  let control: ReactNode;
  if (steps > 200) {
    control = (
      <form
        className="cx-eq-number"
        onSubmit={(event) => {
          event.preventDefault();
          const value = Number(draft.replace(',', '.'));
          if (Number.isFinite(value)) send(value);
        }}
      >
        <input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft}
          disabled={unavailable}
          aria-label={title}
          onChange={(event) => setDraft(event.target.value)}
        />
        {unit ? <span className="cx-eq-muted">{unit}</span> : null}
        <button type="submit" className="ui-button" disabled={unavailable || draft === String(current)}>{t('equipment.save')}</button>
      </form>
    );
  } else if (mode === 'slider' && steps > 4) {
    control = (
      <RangeField
        label={title}
        ariaLabel={title}
        value={known ? current : min}
        min={min}
        max={max}
        step={step}
        format={format}
        disabled={unavailable}
        onCommit={send}
      />
    );
    return (
      <li className="cx-eq-row cx-eq-row--stacked">
        {description ? <span className="cx-eq-muted">{description}</span> : null}
        <span className="cx-eq-row__control">{control}</span>
        {pending !== null ? (
          <ConfirmBar
            text={t('equipment.confirm.number', { name: title, value: format(pending) })}
            confirmLabel={t('equipment.confirm.apply')}
            onConfirm={() => {
              void run('number', 'set_value', { entity_id: entity.entityId, value: pending });
              setPending(null);
            }}
            onCancel={() => setPending(null)}
          />
        ) : null}
      </li>
    );
  } else {
    control = (
      <span className="cx-eq-number">
        <button type="button" aria-label={t('equipment.number.less', { name: title })} disabled={unavailable || !known || current <= min} onClick={() => send(current - step)}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <span className="cx-eq-number__value" aria-live="polite">{known ? format(current) : '—'}</span>
        <button type="button" aria-label={t('equipment.number.more', { name: title })} disabled={unavailable || !known || current >= max} onClick={() => send(current + step)}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </span>
    );
  }

  return (
    <ControlRow title={title} description={description ?? t('equipment.number.range', { min: format(min), max: format(max) })}>
      {pending !== null ? (
        <ConfirmBar
          text={t('equipment.confirm.number', { name: title, value: format(pending) })}
          confirmLabel={t('equipment.confirm.apply')}
          onConfirm={() => {
            void run('number', 'set_value', { entity_id: entity.entityId, value: pending });
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      ) : (
        control
      )}
    </ControlRow>
  );
}

/** One entity in a plain row, its control chosen by its domain. */
export function EntityRow({
  entity,
  state,
  run,
  description,
  optionName,
}: {
  entity: ApplianceEntity;
  state: HaEntityState | undefined;
  run: RunService;
  description?: string;
  // How a select's option is named; options that are entity ids read better as their names.
  optionName?: (option: string) => string;
}) {
  const { t } = useI18n();
  const nameOf = optionName ?? ((option: string) => optionLabel(option, t));
  const reading = useReading();
  const unavailable = !state || state.state === 'unavailable';
  const id = { entity_id: entity.entityId };
  switch (entity.domain) {
    case 'switch':
    case 'input_boolean':
    case 'light':
    case 'siren': {
      const domain = entity.domain;
      return (
        <ControlRow title={entity.label} description={description}>
          <Switch
            checked={state?.state === 'on'}
            disabled={unavailable}
            label={entity.label}
            onChange={(on) => void run(domain, on ? 'turn_on' : 'turn_off', id)}
          />
        </ControlRow>
      );
    }
    case 'lock':
      return (
        <ControlRow title={entity.label} description={description ?? t(state?.state === 'locked' ? 'equipment.lock.locked' : 'equipment.lock.unlocked')}>
          <Switch
            checked={state?.state === 'locked'}
            disabled={unavailable}
            label={entity.label}
            onChange={(locked) => void run('lock', locked ? 'lock' : 'unlock', id)}
          />
        </ControlRow>
      );
    case 'number':
      return <NumberControl entity={entity} state={state} run={run} description={description} />;
    case 'select':
    case 'input_select': {
      const options = listAttr(state, 'options');
      const domain = entity.domain;
      const choose = (option: string) => void run(domain, 'select_option', { ...id, option });
      return (
        <ControlRow title={entity.label} description={description} stacked={options.length <= 8}>
          {options.length <= 8 ? (
            <ChoiceRow
              label={entity.label}
              options={options.map((option) => ({ value: option, label: nameOf(option) }))}
              value={state?.state}
              onChange={choose}
            />
          ) : (
            <select
              className="ui-input h-11 rounded-xl px-3 text-sm"
              value={state?.state ?? ''}
              disabled={unavailable}
              aria-label={entity.label}
              onChange={(event) => choose(event.target.value)}
            >
              {options.map((option) => (
                <option key={option} value={option}>{nameOf(option)}</option>
              ))}
            </select>
          )}
        </ControlRow>
      );
    }
    case 'button':
    case 'input_button':
      return (
        <ControlRow title={entity.label} description={description}>
          <ActionButton
            label={t('equipment.button.press')}
            disabled={unavailable}
            confirmText={isSensitive(entity) ? t('equipment.confirm.button', { name: entity.label }) : undefined}
            onRun={() => void run(entity.domain, 'press', id)}
          />
        </ControlRow>
      );
    default:
      return <ControlRow title={entity.label} description={description} value={reading(entity, state)} />;
  }
}

const CONTROL_ORDER = ['switch', 'light', 'lock', 'select', 'number', 'button', 'siren', 'text', 'sensor', 'binary_sensor', 'event', 'update'];

function byDomain(left: ApplianceEntity, right: ApplianceEntity) {
  const order = (entity: ApplianceEntity) => {
    const index = CONTROL_ORDER.indexOf(entity.domain);
    return index < 0 ? CONTROL_ORDER.length : index;
  };
  return order(left) - order(right) || left.label.localeCompare(right.label);
}

/**
 * Everything a profile did not draw: the controls, then the settings, then the
 * diagnostics folded away. Entities hidden in Home Assistant stay hidden.
 */
export function RemainingEntities({
  entities,
  states,
  run,
  shown,
}: {
  entities: readonly ApplianceEntity[];
  states: HaEntityStateMap;
  run: RunService;
  shown: ReadonlySet<string>;
}) {
  const { t } = useI18n();
  const optionName = (option: string) => {
    const friendly = states[option]?.rawAttributes?.friendly_name;
    return typeof friendly === 'string' && friendly.trim() ? friendly.trim() : optionLabel(option, t);
  };
  const rest = entities.filter((entity) => !shown.has(entity.entityId) && !entity.hidden && !entity.pageHidden && states[entity.entityId]);
  const controls = rest.filter((entity) => entity.category === null).sort(byDomain);
  const settings = rest.filter((entity) => entity.category === 'config').sort(byDomain);
  const diagnostics = rest.filter((entity) => entity.category === 'diagnostic').sort(byDomain);
  const rows = (list: ApplianceEntity[]) => (
    <ul className="cx-eq-rows">
      {list.map((entity) => (
        <EntityRow key={entity.entityId} entity={entity} state={states[entity.entityId]} run={run} optionName={optionName} />
      ))}
    </ul>
  );
  return (
    <>
      {controls.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.appliance.more')}</h2>
          {rows(controls)}
        </section>
      ) : null}
      {settings.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.appliance.settings')}</h2>
          {rows(settings)}
        </section>
      ) : null}
      {diagnostics.length > 0 ? (
        <details className="cx-eq-details">
          <summary>{t('equipment.appliance.diagnostics', { count: diagnostics.length })}</summary>
          <div>{rows(diagnostics)}</div>
        </details>
      ) : null}
    </>
  );
}
