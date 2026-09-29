import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityStateMap } from '../../types/ha';
import { describeTile } from '../home/tileModel';
import { ActionDetail, type ActionCommands } from './ActionDetail';
import { HumidifierDetail, WaterHeaterDetail, type HumidifierCommands, type WaterHeaterCommands } from './ApplianceDetails';
import { ClimateDetail, type ClimateCommands } from './ClimateDetail';
import { CoverDetail, MediaDetail, type CoverCommands, type MediaCommands } from './CoverMediaDetail';
import { DetailSection, PowerButton, ReadingList, ToggleList } from './DetailParts';
import { SettingList, type SettingCommands } from './DeviceParts';
import { FanDetail, type FanCommands } from './FanDetail';
import { NumberDetail, SelectDetail, type NumberCommands, type SelectCommands } from './HelperDetails';
import { LightDetail, type LightCommands } from './LightDetail';
import { findRelatedEntities } from './relatedEntities';
import { SensorDetail } from './SensorDetail';
import { VacuumDetail, type VacuumCommands } from './VacuumDetail';
import { AlarmDetail, type AlarmCommands } from './AlarmDetail';
import { CameraDetail, type CameraCommands } from './CameraDetail';
import { pickCameraControls } from './cameraModel';
import type { DetailActivity } from './securityActivityModel';
import type { HaApiCaller } from '../../services/haHistory';
import { LockDetail, type LockCommands } from './LockDetail';
import { findLockSensors, lockSensorEntityIds } from './lockModel';
import { SirenDetail, ValveDetail, type SirenCommands, type ValveCommands } from './ValveSirenDetails';
import './detail.css';

// The device kinds with a compact detail. Everything else keeps its full panel.
const COMPACT_KINDS = new Set<Widget['kind']>([
  'climate',
  'light',
  'switch',
  'fan',
  'cover',
  'media',
  'vacuum',
  'sensor',
  'action',
  'number',
  'select',
  'humidifier',
  'water_heater',
  'valve',
  'siren',
  'lock',
  'alarm',
  'camera',
]);

// Kinds the old side panel has nothing for: their compact detail is all there
// is, so it offers no "All controls".
const WITHOUT_FULL_PANEL = new Set<Widget['kind']>(['action', 'number', 'select', 'humidifier', 'water_heater', 'valve', 'siren', 'lock', 'alarm', 'camera']);

export function hasCompactDetail(widget: Widget | null | undefined): widget is Widget {
  return Boolean(widget && COMPACT_KINDS.has(widget.kind));
}

const COMPACT_KIND_BY_DOMAIN: Record<string, Widget['kind']> = {
  media_player: 'media',
  light: 'light',
  switch: 'switch',
  input_boolean: 'switch',
  fan: 'fan',
  climate: 'climate',
  cover: 'cover',
  vacuum: 'vacuum',
  sensor: 'sensor',
  binary_sensor: 'sensor',
  scene: 'action',
  script: 'action',
  button: 'action',
  input_button: 'action',
  number: 'number',
  input_number: 'number',
  select: 'select',
  input_select: 'select',
  humidifier: 'humidifier',
  water_heater: 'water_heater',
  valve: 'valve',
  siren: 'siren',
  lock: 'lock',
  alarm_control_panel: 'alarm',
  camera: 'camera',
};

// The compact detail kind for an entity that has no card on Home (a player
// with no room, say), or undefined when it has none.
export function compactKindForEntity(entityId: string): Widget['kind'] | undefined {
  return COMPACT_KIND_BY_DOMAIN[entityId.split('.')[0]];
}

export type DetailRoomOption = { id: string; name: string };

export type DetailRoomControl = {
  areaId: string | null;
  options: DetailRoomOption[];
  // Resolves false when Home Assistant refused the change.
  onChange: (areaId: string | null) => Promise<boolean>;
};

export type CompactDeviceCommands = {
  climate: ClimateCommands;
  light: LightCommands;
  fan: FanCommands;
  cover: CoverCommands;
  media: MediaCommands;
  toggleSwitch: () => void;
  toggleRelated: (entityId: string, next: boolean) => void;
  // Optional so a caller without them still draws the kinds above; the
  // sheet shows nothing for a kind whose commands are missing.
  vacuum?: VacuumCommands;
  action?: ActionCommands;
  number?: NumberCommands;
  select?: SelectCommands;
  humidifier?: HumidifierCommands;
  waterHeater?: WaterHeaterCommands;
  valve?: ValveCommands;
  siren?: SirenCommands;
  // The device's other settings: modes, levels and buttons of its siblings.
  related?: SettingCommands;
  // Locks and the alarm go through MainBoard's protected flows (code, keypad,
  // device confirmation).
  lock?: LockCommands;
  alarm?: AlarmCommands;
  // Pan and tilt; a camera's direction buttons fall back to `related`.
  camera?: CameraCommands;
};

type CompactDeviceSheetProps = {
  widget: Widget;
  roomName?: string;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  commands: CompactDeviceCommands;
  onClose: () => void;
  onShowAllControls: () => void;
  // Present for administrators: moves the device to another room.
  room?: DetailRoomControl;
  // A sensor's last 24 hours, oldest first; undefined while it loads.
  history?: number[];
  // A lock's or an alarm's recent changes, as MainBoard loads them.
  activity?: DetailActivity;
  // Reads Home Assistant's recorder: a camera's recent events.
  callApi?: HaApiCaller;
};

// A device's detail as the redesign draws it: the controls people use every
// day, the device's own extra switches and readings, and a way to the full
// panel for everything else.
export function CompactDeviceSheet({
  widget,
  roomName,
  states,
  entityRegistry,
  deviceRegistry,
  commands,
  onClose,
  onShowAllControls,
  room,
  history,
  activity,
  callApi,
}: CompactDeviceSheetProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const entity = states[widget.entityId];
  const presentation = describeTile(widget, entity, t, (value, options) => formatNumber(value, options));
  const related = useMemo(
    () =>
      findRelatedEntities({
        entityId: widget.entityId,
        entityRegistry,
        deviceRegistry,
        states,
        format: (value, options) => formatNumber(value, options),
        t,
        formatDate,
        // A camera keeps privacy, detection and recording among dozens of
        // settings, chosen before the list is cut short.
        pick: widget.kind === 'camera' ? pickCameraControls : undefined,
      }),
    [deviceRegistry, entityRegistry, formatDate, formatNumber, states, t, widget.entityId, widget.kind],
  );
  const subtitle = roomName ? `${roomName} · ${presentation.status}` : presentation.status;
  // A vacuum shows its battery next to its state, so the reading is not repeated.
  const readings = widget.kind === 'vacuum' && related.battery
    ? related.readings.filter((reading) => reading.entityId !== related.battery?.entityId)
    : related.readings;
  const lockSensors = useMemo(
    () =>
      widget.kind === 'lock'
        ? findLockSensors({ entityId: widget.entityId, batteryEntityId: widget.lockBatteryEntityId, states, entityRegistry })
        : undefined,
    [entityRegistry, states, widget.entityId, widget.kind, widget.lockBatteryEntityId],
  );
  // The lock shows its door and battery itself.
  const shownIds = lockSensors ? lockSensorEntityIds(lockSensors) : null;
  const shownReadings = shownIds ? readings.filter((reading) => !shownIds.has(reading.entityId)) : readings;
  const { toggles, settings } = related;

  const panel = (() => {
    if (!entity || presentation.unavailable) return null;
    switch (widget.kind) {
      case 'climate':
        return <ClimateDetail entity={entity} commands={commands.climate} />;
      case 'light':
        return <LightDetail entity={entity} commands={commands.light} />;
      case 'fan':
        return <FanDetail entity={entity} commands={commands.fan} />;
      case 'cover':
        return <CoverDetail entity={entity} commands={commands.cover} />;
      case 'media':
        return <MediaDetail entity={entity} commands={commands.media} />;
      case 'switch':
        return (
          <PowerButton
            isOn={presentation.isOn}
            onLabel={t('compact.detail.turnOn')}
            offLabel={t('compact.detail.turnOff')}
            onClick={commands.toggleSwitch}
          />
        );
      case 'vacuum':
        return commands.vacuum ? <VacuumDetail entity={entity} commands={commands.vacuum} battery={related.battery?.level} /> : null;
      case 'sensor':
        return <SensorDetail entityId={widget.entityId} entity={entity} history={history} />;
      case 'action':
        return commands.action ? (
          <ActionDetail entityId={widget.entityId} entity={entity} name={presentation.name} commands={commands.action} />
        ) : null;
      case 'number':
        return commands.number ? <NumberDetail entity={entity} commands={commands.number} /> : null;
      case 'select':
        return commands.select ? <SelectDetail entityId={widget.entityId} entity={entity} commands={commands.select} /> : null;
      case 'humidifier':
        return commands.humidifier ? <HumidifierDetail entity={entity} commands={commands.humidifier} /> : null;
      case 'water_heater':
        return commands.waterHeater ? <WaterHeaterDetail entity={entity} commands={commands.waterHeater} /> : null;
      case 'valve':
        return commands.valve ? <ValveDetail entity={entity} commands={commands.valve} /> : null;
      case 'lock':
        return commands.lock && lockSensors ? (
          <LockDetail entityId={widget.entityId} entity={entity} sensors={lockSensors} commands={commands.lock} activity={activity} />
        ) : null;
      case 'alarm':
        return commands.alarm ? <AlarmDetail entity={entity} commands={commands.alarm} activity={activity} /> : null;
      case 'camera':
        return (
          <CameraDetail
            widget={widget}
            entity={entity}
            name={presentation.name}
            states={states}
            entityRegistry={entityRegistry}
            commands={{ ...commands.camera, onPressButton: commands.camera?.onPressButton ?? commands.related?.onPress }}
            callApi={callApi}
          />
        );
      case 'siren':
        return commands.siren ? <SirenDetail entity={entity} commands={commands.siren} /> : null;
      default:
        return null;
    }
  })();

  return (
    <DetailSheet
      open
      onClose={onClose}
      title={presentation.name}
      subtitle={subtitle}
      icon={presentation.icon}
      tone={presentation.tone}
      closeLabel={t('builder.closeDevice')}
    >
      <div className="cx-detail" data-testid="compact-device-detail">
        {panel}
        {toggles.length > 0 ? (
          <DetailSection title={t('compact.detail.options')}>
            <ToggleList items={toggles} onToggle={commands.toggleRelated} />
          </DetailSection>
        ) : null}
        {settings.length > 0 && commands.related ? (
          <DetailSection title={t('detailDevices.detail.settings')}>
            <SettingList items={settings} commands={commands.related} />
          </DetailSection>
        ) : null}
        {shownReadings.length > 0 ? (
          <DetailSection title={t('compact.detail.readings')}>
            <ReadingList items={shownReadings} />
          </DetailSection>
        ) : null}
        {room ? <RoomPicker room={room} /> : null}
        {WITHOUT_FULL_PANEL.has(widget.kind) ? null : (
          <button type="button" className="cx-secondary-button cx-detail-more" onClick={onShowAllControls}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            {t('compact.detail.allControls')}
          </button>
        )}
      </div>
    </DetailSheet>
  );
}

// Which room the device is in, changeable in place. Home Assistant is the
// authority: the choice shows as saved only once it accepted it.
function RoomPicker({ room }: { room: DetailRoomControl }) {
  const { t } = useI18n();
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const value = pending !== undefined ? pending : room.areaId;

  const choose = async (next: string | null) => {
    setPending(next);
    setFailed(false);
    const saved = await room.onChange(next);
    setPending(undefined);
    setFailed(!saved);
  };

  return (
    <DetailSection title={t('compact.detail.room')}>
      <div className="cx-room-row">
        <select
          className="cx-room-select"
          value={value ?? ''}
          disabled={pending !== undefined}
          aria-label={t('compact.detail.room')}
          onChange={(event) => void choose(event.target.value || null)}
        >
          <option value="">{t('compact.detail.noRoom')}</option>
          {room.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </div>
      {failed ? <p className="cx-room-note cx-room-note--error">{t('compact.detail.roomFailed')}</p> : null}
    </DetailSection>
  );
}
