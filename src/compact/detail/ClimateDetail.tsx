import { Droplet, Flame, Snowflake, Sun, Wind, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HaEntityState } from '../../types/ha';
import {
  BigStepper,
  ChoiceRow,
  DetailSection,
  OptionGrid,
  PowerButton,
  RangeField,
  numberAttribute,
  optionLabel,
  stringAttribute,
  stringList,
} from './DetailParts';
import { RangeStepper, StatusLine } from './DeviceParts';

export type ClimateCommands = {
  onSetpoint: (value: number) => void;
  onPower: () => void;
  onMode: (mode: string) => void;
  onFanMode: (mode: string) => void;
  onPreset: (preset: string) => void;
  onSwing: (swing: string) => void;
  onSwingHorizontal?: (swing: string) => void;
  // Units that dry the air to a target humidity.
  onHumidity?: (percent: number) => void;
  // Heat-cool mode: the low and the high set point together.
  onRange?: (low: number, high: number) => void;
};

// Home Assistant's ClimateEntityFeature.TARGET_HUMIDITY.
const CLIMATE_TARGET_HUMIDITY = 4;

const MODE_ICONS: Record<string, LucideIcon> = {
  cool: Snowflake,
  heat: Flame,
  dry: Droplet,
  fan_only: Wind,
  heat_cool: Sun,
};

// What the unit is doing right now, which can differ from its mode: a
// thermostat in "heat" sits idle once the room is warm.
const ACTION_LABELS: Record<string, TranslationKey> = {
  heating: 'compact.state.heating',
  cooling: 'compact.state.cooling',
  drying: 'compact.state.drying',
  fan: 'compact.state.fanOnly',
  idle: 'compact.state.idle',
  off: 'compact.state.off',
  preheating: 'detailDevices.state.preheating',
  defrosting: 'detailDevices.state.defrosting',
};

export function ClimateDetail({
  entity,
  commands,
  showCurrent = true,
}: {
  entity: HaEntityState;
  commands: ClimateCommands;
  // Off in a room's panel, whose header already says "inside 25°".
  showCurrent?: boolean;
}) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const label = (value: string) => optionLabel(value, t);
  const degrees = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}°`;

  const isOn = entity.state !== 'off';
  const setpoint = numberAttribute(attributes, 'temperature') ?? entity.targetValue;
  const low = numberAttribute(attributes, 'target_temp_low');
  const high = numberAttribute(attributes, 'target_temp_high');
  const step = numberAttribute(attributes, 'target_temp_step') ?? 0.5;
  const min = numberAttribute(attributes, 'min_temp') ?? 7;
  const max = numberAttribute(attributes, 'max_temp') ?? 35;
  const current = numberAttribute(attributes, 'current_temperature');
  const action = stringAttribute(attributes, 'hvac_action');
  // Off is the power button's job, so it is not repeated among the modes.
  const modes = stringList(attributes?.hvac_modes).filter((mode) => mode !== 'off');
  const fanModes = stringList(attributes?.fan_modes);
  const presets = stringList(attributes?.preset_modes);
  const swings = stringList(attributes?.swing_modes);
  const horizontalSwings = stringList(attributes?.swing_horizontal_modes);
  const features = entity.supportedFeatures ?? numberAttribute(attributes, 'supported_features') ?? 0;
  const targetHumidity = numberAttribute(attributes, 'humidity');
  const canSetHumidity = (features & CLIMATE_TARGET_HUMIDITY) !== 0 && targetHumidity !== undefined && Boolean(commands.onHumidity);
  const onRange = commands.onRange;
  // In heat-cool the unit keeps the room between two set points and reports
  // no single one.
  const rangeMode = low !== undefined && high !== undefined && Boolean(onRange) &&
    (entity.state === 'heat_cool' || numberAttribute(attributes, 'temperature') === undefined);

  const round = (value: number) => Math.round(value / step) * step;
  const now = [
    current !== undefined && showCurrent ? t('detailDevices.detail.now', { value: degrees(current) }) : null,
    isOn && action && ACTION_LABELS[action] ? t(ACTION_LABELS[action]) : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      {rangeMode && onRange && low !== undefined && high !== undefined ? (
        <RangeStepper
          format={degrees}
          sides={[
            {
              caption: t('detailDevices.detail.heatTo'),
              value: low,
              decreaseLabel: t('detailDevices.detail.heatDown'),
              increaseLabel: t('detailDevices.detail.heatUp'),
              canDecrease: low - step >= min,
              canIncrease: low + step <= high,
              onDecrease: () => onRange(round(low - step), high),
              onIncrease: () => onRange(round(low + step), high),
            },
            {
              caption: t('detailDevices.detail.coolTo'),
              value: high,
              decreaseLabel: t('detailDevices.detail.coolDown'),
              increaseLabel: t('detailDevices.detail.coolUp'),
              canDecrease: high - step >= low,
              canIncrease: high + step <= max,
              onDecrease: () => onRange(low, round(high - step)),
              onIncrease: () => onRange(low, round(high + step)),
            },
          ]}
        />
      ) : typeof setpoint === 'number' ? (
        <BigStepper
          value={degrees(setpoint)}
          caption={t('compact.detail.setpoint')}
          decreaseLabel={t('controls.climate.decreaseTemperature')}
          increaseLabel={t('controls.climate.increaseTemperature')}
          canDecrease={setpoint - step >= min}
          canIncrease={setpoint + step <= max}
          onDecrease={() => commands.onSetpoint(round(setpoint - step))}
          onIncrease={() => commands.onSetpoint(round(setpoint + step))}
        />
      ) : null}
      {now ? <StatusLine>{now}</StatusLine> : null}

      <PowerButton isOn={isOn} onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />

      {modes.length > 1 ? (
        <DetailSection title={t('compact.detail.mode')}>
          <OptionGrid
            label={t('compact.detail.mode')}
            options={modes.map((mode) => ({ value: mode, label: label(mode), icon: MODE_ICONS[mode] }))}
            value={isOn ? entity.state : undefined}
            onChange={commands.onMode}
          />
        </DetailSection>
      ) : null}

      {fanModes.length > 1 ? (
        <DetailSection title={t('compact.detail.fanSpeed')}>
          <ChoiceRow
            label={t('compact.detail.fanSpeed')}
            options={fanModes.map((mode) => ({ value: mode, label: label(mode) }))}
            value={stringAttribute(attributes, 'fan_mode')}
            onChange={commands.onFanMode}
          />
        </DetailSection>
      ) : null}

      {presets.length > 1 ? (
        <DetailSection title={t('compact.detail.preset')}>
          <ChoiceRow
            label={t('compact.detail.preset')}
            options={presets.map((preset) => ({ value: preset, label: label(preset) }))}
            value={stringAttribute(attributes, 'preset_mode')}
            onChange={commands.onPreset}
          />
        </DetailSection>
      ) : null}

      {swings.length > 1 ? (
        <DetailSection title={t('compact.detail.swing')}>
          <ChoiceRow
            label={t('compact.detail.swing')}
            options={swings.map((swing) => ({ value: swing, label: label(swing) }))}
            value={stringAttribute(attributes, 'swing_mode')}
            onChange={commands.onSwing}
          />
        </DetailSection>
      ) : null}

      {horizontalSwings.length > 1 && commands.onSwingHorizontal ? (
        <DetailSection title={t('detailExtras.swingHorizontal')}>
          <ChoiceRow
            label={t('detailExtras.swingHorizontal')}
            options={horizontalSwings.map((swing) => ({ value: swing, label: label(swing) }))}
            value={stringAttribute(attributes, 'swing_horizontal_mode')}
            onChange={commands.onSwingHorizontal}
          />
        </DetailSection>
      ) : null}

      {canSetHumidity && targetHumidity !== undefined && commands.onHumidity ? (
        <RangeField
          label={t('detailExtras.humidity')}
          value={targetHumidity}
          min={numberAttribute(attributes, 'min_humidity') ?? 30}
          max={numberAttribute(attributes, 'max_humidity') ?? 99}
          step={numberAttribute(attributes, 'target_humidity_step') ?? 1}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          onCommit={commands.onHumidity}
        />
      ) : null}
    </>
  );
}
