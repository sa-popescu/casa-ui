import { useState } from 'react';
import { Crosshair, Home, LocateFixed, Pause, Play, Square } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { MockEntityState } from '../../types/ha';
import { ChoiceRow, DetailSection, numberAttribute, optionLabel, stringAttribute, stringList } from './DetailParts';
import { ActionButton, StatusLine } from './DeviceParts';
import './detailExtras.css';

export type VacuumCommands = {
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onDock: () => void;
  onLocate: () => void;
  onFanSpeed: (speed: string) => void;
  onSpot?: () => void;
  // The rooms the vacuum's map knows (Home Assistant's area mapping), and
  // cleaning a chosen few of them.
  areas?: Array<{ id: string; name: string }>;
  onCleanAreas?: (areaIds: string[]) => void;
};

// Home Assistant's vacuum feature bits.
const VACUUM_PAUSE = 4;
const VACUUM_STOP = 8;
const VACUUM_RETURN_HOME = 16;
const VACUUM_LOCATE = 512;
const VACUUM_CLEAN_SPOT = 1024;
const VACUUM_CLEAN_AREA = 16384;

// Set on the entity by MainBoard from the vacuum's map image, when it has one.
const MAP_URL_ATTRIBUTE = '__dashboard_map_url';

const STATE_LABELS: Record<string, TranslationKey> = {
  cleaning: 'compact.state.cleaning',
  docked: 'compact.state.docked',
  returning: 'compact.state.returning',
  paused: 'compact.state.paused',
  idle: 'compact.state.idle',
  error: 'detailDevices.state.error',
};

// Choosing rooms, then cleaning them: several can be picked at once.
function RoomCleaning({
  areas,
  onClean,
}: {
  areas: Array<{ id: string; name: string }>;
  onClean: (areaIds: string[]) => void;
}) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string[]>([]);
  const toggle = (id: string) =>
    setChosen((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));
  return (
    <DetailSection title={t('detailExtras.vacuumRooms')}>
      <div className="cx-extras-chips" role="group" aria-label={t('detailExtras.vacuumRooms')}>
        {areas.map((area) => (
          <button
            key={area.id}
            type="button"
            className="cx-choice"
            aria-pressed={chosen.includes(area.id)}
            onClick={() => toggle(area.id)}
          >
            {area.name}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="cx-secondary-button cx-extras-wide"
        disabled={chosen.length === 0}
        onClick={() => {
          onClean(chosen);
          setChosen([]);
        }}
      >
        {t('detailExtras.vacuumCleanRooms')}
      </button>
    </DetailSection>
  );
}

// A robot vacuum: start or pause, back to the dock, find it, how hard it
// sucks, its battery, a spot or a few rooms to clean, and its map.
export function VacuumDetail({
  entity,
  commands,
  battery,
  name,
}: {
  entity: MockEntityState;
  commands: VacuumCommands;
  // From a battery sensor of the same device, for vacuums that no longer
  // report it as an attribute.
  battery?: number;
  name?: string;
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
  // Paused or on its way back, it can still be told to stop where it is.
  const canStop = (state === 'paused' || state === 'returning') && (supported & VACUUM_STOP) !== 0;
  const canSpot = !cleaning && supports(VACUUM_CLEAN_SPOT) && Boolean(commands.onSpot);
  const areas = commands.areas ?? [];
  const canCleanAreas = !cleaning && areas.length > 0 && supports(VACUUM_CLEAN_AREA) && Boolean(commands.onCleanAreas);
  const mapUrl = stringAttribute(attributes, MAP_URL_ATTRIBUTE);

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

      <div className="cx-button-row cx-extras-button-row">
        {supports(VACUUM_RETURN_HOME) ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onDock} disabled={state === 'docked'}>
            <Home size={16} aria-hidden="true" />
            {t('detailDevices.detail.vacuumDock')}
          </button>
        ) : null}
        {canStop ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onStop}>
            <Square size={14} aria-hidden="true" />
            {t('vacuum.action.stop')}
          </button>
        ) : null}
        {supports(VACUUM_LOCATE) ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onLocate}>
            <LocateFixed size={16} aria-hidden="true" />
            {t('detailDevices.detail.vacuumLocate')}
          </button>
        ) : null}
        {canSpot ? (
          <button type="button" className="cx-secondary-button" onClick={commands.onSpot}>
            <Crosshair size={16} aria-hidden="true" />
            {t('detailExtras.vacuumSpot')}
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

      {canCleanAreas && commands.onCleanAreas ? <RoomCleaning areas={areas} onClean={commands.onCleanAreas} /> : null}

      {mapUrl ? (
        <DetailSection title={t('detailExtras.vacuumMap')}>
          <img className="cx-extras-map" src={mapUrl} alt={t('vacuum.map.alt', { name: name ?? stateLabel })} loading="lazy" />
        </DetailSection>
      ) : null}
    </>
  );
}
