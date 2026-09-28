import { Droplet, Flame, Snowflake, Sun, Wind, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import {
  BigStepper,
  ChoiceRow,
  DetailSection,
  OptionGrid,
  PowerButton,
  humanizeOption,
  numberAttribute,
  stringAttribute,
  stringList,
} from './DetailParts';

export type ClimateCommands = {
  onSetpoint: (value: number) => void;
  onPower: () => void;
  onMode: (mode: string) => void;
  onFanMode: (mode: string) => void;
  onPreset: (preset: string) => void;
  onSwing: (swing: string) => void;
};

const MODE_ICONS: Record<string, LucideIcon> = {
  cool: Snowflake,
  heat: Flame,
  dry: Droplet,
  fan_only: Wind,
  heat_cool: Sun,
};

// Home Assistant's option values mapped to the labels the climate panel
// already translates. Anything else is shown as Home Assistant names it.
const OPTION_LABEL_KEYS: Record<string, TranslationKey> = {
  off: 'controls.climate.label.off',
  heat: 'controls.climate.label.heat',
  cool: 'controls.climate.label.cool',
  auto: 'controls.climate.label.auto',
  heat_cool: 'controls.climate.label.automatic',
  dry: 'controls.climate.label.dry',
  fan_only: 'controls.climate.label.ventilation',
  low: 'controls.climate.label.low',
  medium: 'controls.climate.label.medium',
  mid: 'controls.climate.label.medium',
  high: 'controls.climate.label.high',
  turbo: 'controls.climate.label.turbo',
  quiet: 'controls.climate.label.quiet',
  silent: 'controls.climate.label.quiet',
  none: 'controls.climate.label.none',
  eco: 'controls.climate.label.eco',
  comfort: 'controls.climate.label.comfort',
  away: 'controls.climate.label.away',
  sleep: 'controls.climate.label.night',
  boost: 'controls.climate.label.boost',
  home: 'controls.climate.label.home',
  activity: 'controls.climate.label.activity',
  vertical: 'controls.climate.label.vertical',
  horizontal: 'controls.climate.label.horizontal',
  both: 'controls.climate.label.both',
  on: 'controls.common.on',
};

export function ClimateDetail({ entity, commands }: { entity: MockEntityState; commands: ClimateCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const label = (value: string) => {
    const key = OPTION_LABEL_KEYS[value.toLowerCase()];
    return key ? t(key) : humanizeOption(value);
  };

  const isOn = entity.state !== 'off';
  const setpoint = numberAttribute(attributes, 'temperature') ?? entity.targetValue;
  const step = numberAttribute(attributes, 'target_temp_step') ?? 0.5;
  const min = numberAttribute(attributes, 'min_temp') ?? 7;
  const max = numberAttribute(attributes, 'max_temp') ?? 35;
  // Off is the power button's job, so it is not repeated among the modes.
  const modes = stringList(attributes?.hvac_modes).filter((mode) => mode !== 'off');
  const fanModes = stringList(attributes?.fan_modes);
  const presets = stringList(attributes?.preset_modes);
  const swings = stringList(attributes?.swing_modes);

  const round = (value: number) => Math.round(value / step) * step;

  return (
    <>
      {typeof setpoint === 'number' ? (
        <BigStepper
          value={`${formatNumber(setpoint, { maximumFractionDigits: 1 })}°`}
          caption={t('compact.detail.setpoint')}
          decreaseLabel={t('controls.climate.decreaseTemperature')}
          increaseLabel={t('controls.climate.increaseTemperature')}
          canDecrease={setpoint - step >= min}
          canIncrease={setpoint + step <= max}
          onDecrease={() => commands.onSetpoint(round(setpoint - step))}
          onIncrease={() => commands.onSetpoint(round(setpoint + step))}
        />
      ) : null}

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
    </>
  );
}
