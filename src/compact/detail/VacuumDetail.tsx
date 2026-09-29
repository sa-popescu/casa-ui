import { Home, LocateFixed, Pause, Play } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import { ChoiceRow, DetailSection, numberAttribute, optionLabel, stringAttribute, stringList } from './DetailParts';
import { ActionButton, StatusLine } from './DeviceParts';

export type VacuumCommands = {
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onDock: () => void;
  onLocate: () => void;
  onFanSpeed: (speed: string) => void;
};

// Home Assistant's vacuum feature bits.
const VACUUM_PAUSE = 4;
const VACUUM_RETURN_HOME = 16;
const VACUUM_LOCATE = 512;

const STATE_LABELS: Record<string, TranslationKey> = {
  cleaning: 'compact.state.cleaning',
  docked: 'compact.state.docked',
  returning: 'compact.state.returning',
  paused: 'compact.state.paused',
  idle: 'compact.state.idle',
  error: 'detailDevices.state.error',
};

// A robot vacuum: start or pause, back to the dock, find it, how hard it
// sucks, and its battery. Maps and rooms stay in the full panel.
export function VacuumDetail({
  entity,
  commands,
  battery,
}: {
  entity: MockEntityState;
  commands: VacuumCommands;
  // From a battery sensor of the same device, for vacuums that no longer
  // report it as an attribute.
  battery?: number;
}) {
  const { t, formatNumber } = useI18n();
  const attributes = entity.rawAttributes;
  const supported = entity.supportedFeatures ?? numberAttribute(attributes, 'supported_features') ?? 0;
  // Unknown features (older integrations report none) show every control.
  const supports = (bit: number) => supported === 0 || (supported & bit) !== 0;
  const state = entity.state;
  const cleaning = state === 'cleaning';
  const level = numberAttribute(attributes, 'battery_level') ?? battery;
  const speeds = stringList(attributes?.fan_speed_list);
  const stateLabel = STATE_LABELS[state] ? t(STATE_LABELS[state]) : optionLabel(state, t);
  const status = [
    stateLabel,
    level !== undefined ? t('detailDevices.detail.battery', { level: `${formatNumber(level, { maximumFractionDigits: 0 })}%` }) : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <StatusLine tone={state === 'error' ? 'error' : undefined}>{status}</StatusLine>

      {cleaning ? (
        <ActionButton
          icon={Pause}
          label={t('detailDevices.detail.vacuumPause')}
          onClick={supports(VACUUM_PAUSE) ? commands.onPause : commands.onStop}
        />
      ) : (
        <ActionButton
          icon={Play}
          label={state === 'paused' ? t('detailDevices.detail.vacuumResume') : t('detailDevices.detail.vacuumStart')}
          onClick={commands.onStart}
        />
      )}

      <div className="cx-button-row">
        {supports(VACUUM_RETURN_HOME) ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onDock} disabled={state === 'docked'}>
            <Home size={16} aria-hidden="true" />
            {t('detailDevices.detail.vacuumDock')}
          </button>
        ) : null}
        {supports(VACUUM_LOCATE) ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onLocate}>
            <LocateFixed size={16} aria-hidden="true" />
            {t('detailDevices.detail.vacuumLocate')}
          </button>
        ) : null}
      </div>

      {speeds.length > 1 ? (
        <DetailSection title={t('detailDevices.detail.suction')}>
          <ChoiceRow
            label={t('detailDevices.detail.suction')}
            options={speeds.map((speed) => ({ value: speed, label: optionLabel(speed, t) }))}
            value={stringAttribute(attributes, 'fan_speed')}
            onChange={commands.onFanSpeed}
          />
        </DetailSection>
      ) : null}
    </>
  );
}
