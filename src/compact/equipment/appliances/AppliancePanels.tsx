import { Droplets, Fan, Flame, Snowflake, Sparkles } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaEntityStateMap } from '../../../types/ha';
import { BigStepper, ChoiceRow, OptionGrid, RangeField, optionLabel, type DetailOption } from '../../detail/DetailParts';
import { ActionButton, ControlRow, EntityRow, NumberControl, isOff, listAttr, numberAttr, stringAttr, useFormatValue, useReading, type RunService } from './applianceControls';
import { findEntity, type Appliance, type ApplianceEntity } from './applianceModel';

/**
 * The main part of an appliance's page, by kind. Each panel draws what the
 * appliance is for (the temperature, the humidity, the speed, a meal) and
 * says which entities it drew, so the page lists the others under it.
 */

export type PanelProps = { appliance: Appliance; states: HaEntityStateMap; run: RunService };

const HVAC_ICONS = { auto: Sparkles, heat_cool: Sparkles, cool: Snowflake, dry: Droplets, fan_only: Fan, heat: Flame } as const;

// Labels for option names the shared list does not know (Gree's fan steps
// and air directions).
const EXTRA_OPTION_KEYS: Record<string, TranslationKey> = {
  medium_low: 'equipment.option.mediumLow',
  medium_high: 'equipment.option.mediumHigh',
  default: 'equipment.option.default',
  swing_full: 'equipment.option.swingFull',
  fixed_upmost: 'equipment.option.fixedUp',
  fixed_middle: 'equipment.option.fixedMiddle',
  fixed_lowest: 'equipment.option.fixedDown',
  swing_downmost: 'equipment.option.swingDown',
  swing_upmost: 'equipment.option.swingUp',
  reverse: 'equipment.option.reverse',
  forward: 'equipment.option.forward',
  cancel: 'equipment.option.noTimer',
  standby: 'equipment.option.standby',
  feeding: 'equipment.option.feeding',
  feeding_complete: 'equipment.option.fed',
};

export function useOptionLabel() {
  const { t } = useI18n();
  return (value: string) => {
    const key = EXTRA_OPTION_KEYS[value];
    return key ? t(key) : optionLabel(value, t);
  };
}

function options(values: readonly string[], label: (value: string) => string, icons?: Record<string, DetailOption['icon']>): DetailOption[] {
  return values.map((value) => ({ value, label: label(value), icon: icons?.[value] }));
}

// ── Climate (the AC) ───────────────────────────────────────────────────────

// What the AC's own switches do, by the names Gree and other integrations give them.
const CLIMATE_SWITCH_HINTS: Array<[RegExp, TranslationKey]> = [
  [/auto.?x.?fan|x.?fan.?automat/i, 'equipment.climate.autoXfanHint'],
  [/x.?fan/i, 'equipment.climate.xfanHint'],
  [/health|s[aă]n[aă]tate/i, 'equipment.climate.healthHint'],
  [/fresh|(^|_)aer$|(^|_)air$/i, 'equipment.climate.airHint'],
  [/auto.?light|lumin[aă].?automat/i, 'equipment.climate.autoLightHint'],
  [/lights?$|lumini|display/i, 'equipment.climate.lightsHint'],
  [/beep|sonerie|buzzer/i, 'equipment.climate.beeperHint'],
];

function climateSwitchHint(entity: ApplianceEntity): TranslationKey | undefined {
  const text = `${entity.originalName} ${entity.entityId.split('.')[1] ?? ''}`;
  return CLIMATE_SWITCH_HINTS.find(([pattern]) => pattern.test(text))?.[1];
}

export function climateEntityIds(appliance: Appliance) {
  return new Set([
    appliance.primaryEntityId ?? '',
    ...appliance.entities.filter((entity) => entity.domain === 'switch' && entity.category !== 'diagnostic').map((entity) => entity.entityId),
  ]);
}

export function ClimatePanel({ appliance, states, run }: PanelProps) {
  const { t } = useI18n();
  const label = useOptionLabel();
  const format = useFormatValue();
  const entityId = appliance.primaryEntityId;
  const state = entityId ? states[entityId] : undefined;
  if (!entityId || !state) return null;
  const id = { entity_id: entityId };
  const min = numberAttr(state, 'min_temp') ?? 16;
  const max = numberAttr(state, 'max_temp') ?? 30;
  const step = numberAttr(state, 'target_temp_step') ?? 0.5;
  const target = numberAttr(state, 'temperature');
  const current = numberAttr(state, 'current_temperature');
  const unit = stringAttr(state, 'temperature_unit') ?? '°C';
  const hvacModes = listAttr(state, 'hvac_modes').filter((mode) => mode !== 'off');
  const fanModes = listAttr(state, 'fan_modes');
  const swingModes = listAttr(state, 'swing_modes');
  const fanMode = stringAttr(state, 'fan_mode');
  const swingMode = stringAttr(state, 'swing_mode');
  const switches = appliance.entities.filter((entity) => entity.domain === 'switch' && !entity.hidden && entity.category !== 'diagnostic');
  const setTarget = (value: number) =>
    void run('climate', 'set_temperature', { ...id, temperature: Number(Math.min(max, Math.max(min, value)).toFixed(1)) });

  return (
    <>
      <section className="cx-eq-panel" aria-label={t('equipment.climate.temperature')}>
        {target !== undefined ? (
          <BigStepper
            value={format(target, '°', step)}
            caption={current !== undefined ? t('equipment.climate.room', { value: format(current, unit, 0.1) }) : t('equipment.climate.set')}
            decreaseLabel={t('equipment.climate.lower')}
            increaseLabel={t('equipment.climate.higher')}
            canDecrease={target > min}
            canIncrease={target < max}
            onDecrease={() => setTarget(target - step)}
            onIncrease={() => setTarget(target + step)}
          />
        ) : (
          <span className="cx-eq-muted">{current !== undefined ? t('equipment.climate.room', { value: format(current, unit, 0.1) }) : ''}</span>
        )}
        <span className="cx-eq-muted">{t('equipment.climate.range', { min: format(min, unit, step), max: format(max, unit, step), step: format(step, '°', step) })}</span>
      </section>
      {hvacModes.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.climate.mode')}</h2>
          <OptionGrid
            label={t('equipment.climate.mode')}
            options={options(hvacModes, label, HVAC_ICONS)}
            value={state.state === 'off' ? undefined : state.state}
            onChange={(mode) => void run('climate', 'set_hvac_mode', { ...id, hvac_mode: mode })}
          />
        </section>
      ) : null}
      {fanModes.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">
            {t('equipment.climate.fan')}
            {fanMode ? <small>{t('equipment.now', { value: label(fanMode) })}</small> : null}
          </h2>
          <ChoiceRow
            label={t('equipment.climate.fan')}
            options={options(fanModes, label)}
            value={fanMode}
            onChange={(mode) => void run('climate', 'set_fan_mode', { ...id, fan_mode: mode })}
          />
        </section>
      ) : null}
      {swingModes.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">
            {t('equipment.climate.swing')}
            {swingMode && !swingModes.includes(swingMode) ? <small>{t('equipment.now', { value: label(swingMode) })}</small> : null}
          </h2>
          <ChoiceRow
            label={t('equipment.climate.swing')}
            options={options(swingModes, label)}
            value={swingMode}
            onChange={(mode) => void run('climate', 'set_swing_mode', { ...id, swing_mode: mode })}
          />
        </section>
      ) : null}
      {switches.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.climate.features')}</h2>
          <ul className="cx-eq-rows">
            {switches.map((entity) => {
              const hint = climateSwitchHint(entity);
              return <EntityRow key={entity.entityId} entity={entity} state={states[entity.entityId]} run={run} description={hint ? t(hint) : undefined} />;
            })}
          </ul>
        </section>
      ) : null}
      <p className="cx-eq-muted">{t('equipment.climate.scheduleHint')}</p>
    </>
  );
}

// ── Humidifier ─────────────────────────────────────────────────────────────

export function humidifierEntityIds(appliance: Appliance) {
  return new Set([appliance.primaryEntityId ?? '', findEntity(appliance, 'number', /mist/i)?.entityId ?? '']);
}

export function HumidifierPanel({ appliance, states, run }: PanelProps) {
  const { t } = useI18n();
  const label = useOptionLabel();
  const entityId = appliance.primaryEntityId;
  const state = entityId ? states[entityId] : undefined;
  if (!entityId || !state) return null;
  const id = { entity_id: entityId };
  const min = numberAttr(state, 'min_humidity') ?? 30;
  const max = numberAttr(state, 'max_humidity') ?? 80;
  const target = numberAttr(state, 'humidity');
  const current = numberAttr(state, 'current_humidity');
  const modes = listAttr(state, 'available_modes');
  const mode = stringAttr(state, 'mode');
  const mist = findEntity(appliance, 'number', /mist/i);
  const setTarget = (value: number) => void run('humidifier', 'set_humidity', { ...id, humidity: Math.min(max, Math.max(min, Math.round(value))) });
  return (
    <>
      <section className="cx-eq-panel" aria-label={t('equipment.humidifier.target')}>
        {target !== undefined ? (
          <BigStepper
            value={`${target}%`}
            caption={current !== undefined ? t('equipment.humidifier.room', { value: `${current}%` }) : t('equipment.humidifier.target')}
            decreaseLabel={t('equipment.humidifier.lower')}
            increaseLabel={t('equipment.humidifier.higher')}
            canDecrease={target > min}
            canIncrease={target < max}
            onDecrease={() => setTarget(target - 5)}
            onIncrease={() => setTarget(target + 5)}
          />
        ) : null}
        <span className="cx-eq-muted">{t('equipment.humidifier.range', { min: `${min}%`, max: `${max}%` })}</span>
      </section>
      {modes.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.climate.mode')}</h2>
          <ChoiceRow
            label={t('equipment.climate.mode')}
            options={options(modes, label)}
            value={mode}
            onChange={(next) => void run('humidifier', 'set_mode', { ...id, mode: next })}
          />
        </section>
      ) : null}
      {mist ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.humidifier.mist')}</h2>
          <ul className="cx-eq-rows">
            <NumberControl entity={mist} state={states[mist.entityId]} run={run} label={t('equipment.humidifier.mist')} description={t('equipment.humidifier.mistHint')} />
          </ul>
        </section>
      ) : null}
    </>
  );
}

// ── Fan ────────────────────────────────────────────────────────────────────

const FAN_DIRECTION = 4;
const FAN_OSCILLATE = 2;

export function fanEntityIds(appliance: Appliance) {
  return new Set([appliance.primaryEntityId ?? '']);
}

export function FanPanel({ appliance, states, run }: PanelProps) {
  const { t } = useI18n();
  const label = useOptionLabel();
  const entityId = appliance.primaryEntityId;
  const state = entityId ? states[entityId] : undefined;
  if (!entityId || !state) return null;
  const id = { entity_id: entityId };
  const features = numberAttr(state, 'supported_features') ?? 0;
  const percentage = numberAttr(state, 'percentage') ?? 0;
  const percentageStep = numberAttr(state, 'percentage_step') ?? 1;
  const speeds = percentageStep > 1 ? Math.round(100 / percentageStep) : 0;
  const speed = speeds > 0 ? Math.round(percentage / percentageStep) : 0;
  const presets = listAttr(state, 'preset_modes');
  const preset = stringAttr(state, 'preset_mode');
  const direction = stringAttr(state, 'direction');
  const oscillating = state.rawAttributes?.oscillating === true;
  return (
    <>
      <section className="cx-eq-panel">
        <h2 className="cx-eq-panel__title">{t('equipment.fan.speed')}</h2>
        {speeds > 0 && speeds <= 10 ? (
          <ChoiceRow
            label={t('equipment.fan.speed')}
            options={Array.from({ length: speeds }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))}
            value={isOff(state.state) ? undefined : String(speed)}
            onChange={(value) => void run('fan', 'set_percentage', { ...id, percentage: Math.min(100, Math.round(Number(value) * percentageStep)) })}
          />
        ) : (
          <RangeField
            label={t('equipment.fan.speed')}
            value={percentage}
            min={0}
            max={100}
            step={Math.max(1, Math.round(percentageStep))}
            format={(value) => `${Math.round(value)}%`}
            onCommit={(value) => void run('fan', 'set_percentage', { ...id, percentage: value })}
          />
        )}
      </section>
      {presets.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.climate.mode')}</h2>
          <ChoiceRow
            label={t('equipment.climate.mode')}
            options={options(presets, label)}
            value={preset}
            onChange={(next) => void run('fan', 'set_preset_mode', { ...id, preset_mode: next })}
          />
        </section>
      ) : null}
      {(features & FAN_DIRECTION) !== 0 || (features & FAN_OSCILLATE) !== 0 ? (
        <section className="cx-eq-panel">
          <ul className="cx-eq-rows">
            {(features & FAN_DIRECTION) !== 0 ? (
              <ControlRow title={t('equipment.fan.direction')} description={t('equipment.fan.directionHint')} stacked>
                <ChoiceRow
                  label={t('equipment.fan.direction')}
                  options={options(['forward', 'reverse'], label)}
                  value={direction}
                  onChange={(next) => void run('fan', 'set_direction', { ...id, direction: next })}
                />
              </ControlRow>
            ) : null}
            {(features & FAN_OSCILLATE) !== 0 ? (
              <ControlRow title={t('equipment.fan.oscillate')}>
                <ActionButton
                  label={t(oscillating ? 'equipment.fan.oscillateOff' : 'equipment.fan.oscillateOn')}
                  onRun={() => void run('fan', 'oscillate', { ...id, oscillating: !oscillating })}
                />
              </ControlRow>
            ) : null}
          </ul>
        </section>
      ) : null}
    </>
  );
}

// ── Pet feeder ─────────────────────────────────────────────────────────────

function feederSlots(appliance: Appliance) {
  return {
    feed: appliance.primaryEntityId ? appliance.entities.find((entity) => entity.entityId === appliance.primaryEntityId) : undefined,
    amount: findEntity(appliance, 'number', /feed.?amount|portion/i),
    status: findEntity(appliance, 'sensor', /stare|status|state/i),
    last: findEntity(appliance, 'sensor', /last/i),
  };
}

export function feederEntityIds(appliance: Appliance) {
  return new Set(Object.values(feederSlots(appliance)).map((entity) => entity?.entityId ?? ''));
}

export function FeederPanel({ appliance, states, run }: PanelProps) {
  const { t } = useI18n();
  const label = useOptionLabel();
  const reading = useReading();
  const slots = feederSlots(appliance);
  const feedState = slots.feed ? states[slots.feed.entityId] : undefined;
  const portions = Number(slots.amount ? states[slots.amount.entityId]?.state : Number.NaN);
  const meal = Number.isFinite(portions) && portions > 0 ? portions : 1;
  const status = slots.status ? states[slots.status.entityId]?.state : undefined;
  return (
    <>
      <section className="cx-eq-panel">
        <h2 className="cx-eq-panel__title">
          {t('equipment.feeder.feed')}
          {status ? <small>{label(status)}</small> : null}
        </h2>
        {slots.feed ? (
          <div className="cx-eq-buttons">
            {[1, 2, 3].map((count) => (
              <ActionButton
                key={count}
                label={t('equipment.feeder.portions', { count })}
                disabled={!feedState || feedState.state === 'unavailable' || status === 'feeding'}
                onRun={() => void run('number', 'set_value', { entity_id: slots.feed!.entityId, value: count })}
              />
            ))}
          </div>
        ) : null}
        {slots.last ? (
          <span className="cx-eq-muted">{t('equipment.feeder.last', { value: reading(slots.last, states[slots.last.entityId]) })}</span>
        ) : null}
      </section>
      {slots.amount ? (
        <section className="cx-eq-panel">
          <ul className="cx-eq-rows">
            <NumberControl
              entity={slots.amount}
              state={states[slots.amount.entityId]}
              run={run}
              label={t('equipment.feeder.amount')}
              description={t('equipment.feeder.amountHint', { count: meal })}
            />
          </ul>
        </section>
      ) : null}
    </>
  );
}

// ── Fridge ─────────────────────────────────────────────────────────────────

export function fridgeEntityIds(appliance: Appliance) {
  return new Set([appliance.primaryEntityId ?? '']);
}

export function FridgePanel({ appliance, states, run }: PanelProps) {
  const { t } = useI18n();
  const format = useFormatValue();
  const entityId = appliance.primaryEntityId;
  const state = entityId ? states[entityId] : undefined;
  if (!entityId || !state) return null;
  const value = Number(state.state);
  const min = numberAttr(state, 'min') ?? 0;
  const max = numberAttr(state, 'max') ?? 8;
  const step = numberAttr(state, 'step') ?? 1;
  const unit = stringAttr(state, 'unit_of_measurement') ?? '°C';
  const set = (next: number) => void run('number', 'set_value', { entity_id: entityId, value: Math.min(max, Math.max(min, next)) });
  return (
    <section className="cx-eq-panel" aria-label={t('equipment.fridge.temperature')}>
      {Number.isFinite(value) ? (
        <BigStepper
          value={format(value, unit, step)}
          caption={t('equipment.fridge.temperature')}
          decreaseLabel={t('equipment.climate.lower')}
          increaseLabel={t('equipment.climate.higher')}
          canDecrease={value > min}
          canIncrease={value < max}
          onDecrease={() => set(value - step)}
          onIncrease={() => set(value + step)}
        />
      ) : (
        <span className="cx-eq-muted">{t('equipment.value.unavailable')}</span>
      )}
      <span className="cx-eq-muted">{t('equipment.number.range', { min: format(min, unit, step), max: format(max, unit, step) })}</span>
    </section>
  );
}

// ── Smart plug ─────────────────────────────────────────────────────────────

function plugReadings(appliance: Appliance) {
  return appliance.entities.filter(
    (entity) =>
      entity.domain === 'sensor' &&
      !entity.hidden &&
      (entity.deviceClass === 'power' || entity.deviceClass === 'energy' || entity.deviceClass === 'voltage' || entity.deviceClass === 'current'),
  );
}

export function plugEntityIds(appliance: Appliance) {
  return new Set([appliance.primaryEntityId ?? '', ...plugReadings(appliance).map((entity) => entity.entityId)]);
}

export function PlugPanel({ appliance, states }: PanelProps) {
  const { t } = useI18n();
  const reading = useReading();
  const readings = plugReadings(appliance);
  return (
    <>
      {!appliance.primaryEntityId ? <p className="cx-eq-warning">{t('equipment.plug.noSwitch')}</p> : null}
      {readings.length > 0 ? (
        <div className="cx-eq-stats">
          {readings.map((entity) => (
            <div key={entity.entityId} className="cx-eq-stat">
              <span className="cx-eq-stat__label">{entity.label}</span>
              <span className="cx-eq-stat__value">{reading(entity, states[entity.entityId])}</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
