import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import {
  BigStepper,
  ChoiceRow,
  DetailSection,
  PowerButton,
  numberAttribute,
  optionLabel,
  stringAttribute,
  stringList,
} from './DetailParts';
import { StatusLine } from './DeviceParts';

export type HumidifierCommands = {
  onPower: () => void;
  onHumidity: (value: number) => void;
  onMode: (mode: string) => void;
};

export type WaterHeaterCommands = {
  onPower: () => void;
  onTemperature: (value: number) => void;
  onOperationMode: (mode: string) => void;
  onAwayMode: (away: boolean) => void;
};

// Home Assistant's water heater feature bits.
const WATER_HEATER_AWAY_MODE = 4;
const WATER_HEATER_ON_OFF = 8;

const HUMIDIFIER_ACTIONS: Record<string, TranslationKey> = {
  humidifying: 'detailDevices.state.humidifying',
  drying: 'compact.state.drying',
  idle: 'compact.state.idle',
  off: 'compact.state.off',
};

function features(entity: MockEntityState) {
  return entity.supportedFeatures ?? numberAttribute(entity.rawAttributes, 'supported_features') ?? 0;
}

// A humidifier or dehumidifier: power, the target humidity in steps, the
// reading now and what it is doing, and its modes.
export function HumidifierDetail({ entity, commands }: { entity: MockEntityState; commands: HumidifierCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const isOn = entity.state === 'on';
  const target = numberAttribute(attributes, 'humidity');
  const current = numberAttribute(attributes, 'current_humidity');
  const min = numberAttribute(attributes, 'min_humidity') ?? 0;
  const max = numberAttribute(attributes, 'max_humidity') ?? 100;
  const step = numberAttribute(attributes, 'target_humidity_step') ?? 1;
  const action = stringAttribute(attributes, 'action');
  const modes = stringList(attributes?.available_modes);
  const percent = (value: number) => `${formatNumber(value, { maximumFractionDigits: 0 })}%`;
  const now = [
    current !== undefined ? t('detailDevices.detail.now', { value: percent(current) }) : null,
    action && HUMIDIFIER_ACTIONS[action] ? t(HUMIDIFIER_ACTIONS[action]) : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      {target !== undefined ? (
        <BigStepper
          value={percent(target)}
          caption={t('detailDevices.detail.targetHumidity')}
          decreaseLabel={t('detailDevices.detail.humidityDown')}
          increaseLabel={t('detailDevices.detail.humidityUp')}
          canDecrease={target - step >= min}
          canIncrease={target + step <= max}
          onDecrease={() => commands.onHumidity(Math.max(min, target - step))}
          onIncrease={() => commands.onHumidity(Math.min(max, target + step))}
        />
      ) : null}
      {now ? <StatusLine>{now}</StatusLine> : null}

      <PowerButton isOn={isOn} onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />

      {modes.length > 1 ? (
        <DetailSection title={t('compact.detail.mode')}>
          <ChoiceRow
            label={t('compact.detail.mode')}
            options={modes.map((mode) => ({ value: mode, label: optionLabel(mode, t) }))}
            value={stringAttribute(attributes, 'mode')}
            onChange={commands.onMode}
          />
        </DetailSection>
      ) : null}
    </>
  );
}

// A water heater or boiler: the water temperature, its operation modes, away
// mode, and power when it can be switched off.
export function WaterHeaterDetail({ entity, commands }: { entity: MockEntityState; commands: WaterHeaterCommands }) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const supported = features(entity);
  const canSwitch = (supported & WATER_HEATER_ON_OFF) !== 0;
  const isOn = entity.state !== 'off';
  const target = numberAttribute(attributes, 'temperature');
  const current = numberAttribute(attributes, 'current_temperature');
  const min = numberAttribute(attributes, 'min_temp') ?? 30;
  const max = numberAttribute(attributes, 'max_temp') ?? 70;
  const step = numberAttribute(attributes, 'target_temp_step') ?? 1;
  const operation = stringAttribute(attributes, 'operation_mode') ?? entity.state;
  // With a power button, "off" is its job and is not repeated among the modes.
  const operations = stringList(attributes?.operation_list).filter((mode) => !canSwitch || mode !== 'off');
  const awayMode = stringAttribute(attributes, 'away_mode');
  const degrees = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}°`;

  return (
    <>
      {target !== undefined ? (
        <BigStepper
          value={degrees(target)}
          caption={t('detailDevices.detail.waterTemperature')}
          decreaseLabel={t('controls.climate.decreaseTemperature')}
          increaseLabel={t('controls.climate.increaseTemperature')}
          canDecrease={target - step >= min}
          canIncrease={target + step <= max}
          onDecrease={() => commands.onTemperature(Math.max(min, target - step))}
          onIncrease={() => commands.onTemperature(Math.min(max, target + step))}
        />
      ) : null}
      {current !== undefined ? <StatusLine>{t('detailDevices.detail.now', { value: degrees(current) })}</StatusLine> : null}

      {canSwitch ? (
        <PowerButton isOn={isOn} onLabel={t('compact.detail.turnOn')} offLabel={t('compact.detail.turnOff')} onClick={commands.onPower} />
      ) : null}

      {operations.length > 1 ? (
        <DetailSection title={t('compact.detail.mode')}>
          <ChoiceRow
            label={t('compact.detail.mode')}
            options={operations.map((mode) => ({ value: mode, label: optionLabel(mode, t) }))}
            value={operation}
            onChange={commands.onOperationMode}
          />
        </DetailSection>
      ) : null}

      {(supported & WATER_HEATER_AWAY_MODE) !== 0 && awayMode ? (
        <ul className="cx-detail-list">
          <li className="cx-detail-list__row">
            <span className="cx-detail-list__label">{t('detailDevices.detail.awayMode')}</span>
            <Switch checked={awayMode === 'on'} onChange={commands.onAwayMode} label={t('detailDevices.detail.awayMode')} />
          </li>
        </ul>
      ) : null}
    </>
  );
}
