import { RotateCcw, RotateCw } from 'lucide-react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { MockEntityState } from '../../types/ha';
import {
  ChoiceRow,
  DetailSection,
  OptionGrid,
  PowerButton,
  RangeField,
  humanizeOption,
  numberAttribute,
  stringAttribute,
  stringList,
} from './DetailParts';

export type FanDirection = 'forward' | 'reverse';

export type FanCommands = {
  onPower: () => void;
  onSpeed: (percent: number) => void;
  onPreset: (preset: string) => void;
  onDirection: (direction: FanDirection) => void;
  onOscillate: (oscillating: boolean) => void;
};

// Up to eight speeds read better as chips than as a slider.
const MAX_SPEED_CHIPS = 8;

export function FanDetail({ entity, commands }: { entity: MockEntityState; commands: FanCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const isOn = entity.state === 'on';
  const percentage = numberAttribute(attributes, 'percentage') ?? 0;
  const stepSize = numberAttribute(attributes, 'percentage_step');
  const speedCount = stepSize && stepSize > 0 ? Math.round(100 / stepSize) : undefined;
  const presets = stringList(attributes?.preset_modes);
  const direction = stringAttribute(attributes, 'direction');
  const oscillating = attributes?.oscillating;
  const hasSpeed = attributes?.percentage !== undefined || Boolean(stepSize);

  const speedOptions = speedCount && speedCount <= MAX_SPEED_CHIPS
    ? Array.from({ length: speedCount }, (_, index) => {
        const value = Math.round(((index + 1) * 100) / speedCount);
        return { value: String(value), label: String(index + 1) };
      })
    : null;
  const currentSpeed = speedOptions
    ? speedOptions.reduce((closest, option) =>
        Math.abs(Number(option.value) - percentage) < Math.abs(Number(closest.value) - percentage) ? option : closest,
      ).value
    : undefined;

  return (
    <>
      <PowerButton isOn={isOn} onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />

      {hasSpeed && speedOptions ? (
        <DetailSection title={t('compact.detail.speed')}>
          <ChoiceRow
            label={t('compact.detail.speed')}
            options={speedOptions}
            value={isOn ? currentSpeed : undefined}
            onChange={(value) => commands.onSpeed(Number(value))}
          />
        </DetailSection>
      ) : hasSpeed ? (
        <RangeField
          label={t('compact.detail.speed')}
          value={isOn ? percentage : 0}
          format={(value) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`}
          onCommit={commands.onSpeed}
        />
      ) : null}

      {presets.length > 1 ? (
        <DetailSection title={t('compact.detail.mode')}>
          <ChoiceRow
            label={t('compact.detail.mode')}
            options={presets.map((preset) => ({ value: preset, label: humanizeOption(preset) }))}
            value={stringAttribute(attributes, 'preset_mode')}
            onChange={commands.onPreset}
          />
        </DetailSection>
      ) : null}

      {direction ? (
        <DetailSection title={t('compact.detail.direction')}>
          <OptionGrid
            label={t('compact.detail.direction')}
            options={[
              { value: 'forward', label: t('controls.fan.direction.forward'), icon: RotateCw },
              { value: 'reverse', label: t('controls.fan.direction.reverse'), icon: RotateCcw },
            ]}
            value={direction}
            onChange={(value) => commands.onDirection(value as FanDirection)}
          />
        </DetailSection>
      ) : null}

      {typeof oscillating === 'boolean' ? (
        <ul className="cx-detail-list">
          <li className="cx-detail-list__row">
            <span className="cx-detail-list__label">{t('controls.fan.oscillation')}</span>
            <Switch checked={oscillating} onChange={commands.onOscillate} label={t('controls.fan.oscillation')} />
          </li>
        </ul>
      ) : null}
    </>
  );
}
