import { useMemo, useState } from 'react';
import { DetailSheet } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import { buildMediaSurfaceModel, resolveMediaGroupingOptions } from '../../pages/media/mediaSurfaceModel';
import type { HaDeviceRegistryEntry, HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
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
import { linkedEntityIds } from './linkedEntities';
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

// The device kinds with a compact detail.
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
  return COMPACT_KIND_BY_DOMAIN[entityId.split('.')[0]!];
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

export type DeviceDetailContentProps = {
  widget: Widget;
  states: HaEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  deviceRegistry: HaDeviceRegistryEntry[];
  commands: CompactDeviceCommands;
  // A sensor's last 24 hours, oldest first; undefined while it loads.
  history?: number[];
  // The same for a switch's power meter (the card's own setting).
  consumptionHistory?: number[];
  // A lock's or an alarm's recent changes, as MainBoard loads them.
  activity?: DetailActivity;
  // The device's options, settings and readings folded under "More", for a
  // room's panel where only the main control shows at first.
  foldExtras?: boolean;
  // Reads Home Assistant's recorder: a camera's recent events.
  callApi?: HaApiCaller;
  // Room names for a player's speaker groups.
  areas?: HaArea[];
};

type CompactDeviceSheetProps = DeviceDetailContentProps & {
  roomName?: string;
  onClose: () => void;
  // Present for administrators: moves the device to another room.
  room?: DetailRoomControl;
  // Present for administrators: gives it another name in Home Assistant.
  // Resolves false when Home Assistant refused the change.
  onRename?: (name: string) => Promise<boolean>;
};

// A device's controls as the redesign draws them: the ones people use every
// day, then the device's own extra switches, settings and readings, and the
// ones its card links to it. Drawn in the detail sheet and, for a room's
// appliances, in place on the room's page.
export function DeviceDetailContent({
  widget,
  states,
  entityRegistry,
  deviceRegistry,
  commands,
  history,
  consumptionHistory,
  activity,
  callApi,
  areas,
  foldExtras = false,
}: DeviceDetailContentProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const entity = states[widget.entityId];
  const presentation = describeTile(widget, entity, t, (value, options) => formatNumber(value, options));
  const linkedKey = linkedEntityIds(widget).join('|');
  const linkedIds = useMemo(() => (linkedKey ? linkedKey.split('|') : []), [linkedKey]);
  const consumptionId = widget.kind === 'switch' ? widget.switchConsumptionEntityId?.trim() : undefined;
  const consumption = consumptionId ? states[consumptionId] : undefined;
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
        linkedEntityIds: linkedIds,
      }),
    [deviceRegistry, entityRegistry, formatDate, formatNumber, linkedIds, states, t, widget.entityId, widget.kind],
  );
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
  // A switch shows its power meter above, so it is not listed again.
  const shownReadings = readings.filter(
    (reading) => !shownIds?.has(reading.entityId) && reading.entityId !== consumptionId,
  );
  const { toggles, settings } = related;
  // A player's speaker groups, worked out as the Media page does, so a
  // television reached through several integrations is still one player.
  const canGroupMedia = widget.kind === 'media' && Boolean(commands.media.onGroup);
  const mediaGrouping = useMemo(() => {
    if (!canGroupMedia) return null;
    const model = buildMediaSurfaceModel({ states, entityRegistry, deviceRegistry, areas });
    return resolveMediaGroupingOptions(model, widget.entityId);
  }, [areas, canGroupMedia, deviceRegistry, entityRegistry, states, widget.entityId]);

  const panel = (() => {
    if (!entity || presentation.unavailable) return null;
    switch (widget.kind) {
      case 'climate':
        return <ClimateDetail entity={entity} commands={commands.climate} showCurrent={!foldExtras} />;
      case 'light':
        return <LightDetail entity={entity} commands={commands.light} />;
      case 'fan':
        return <FanDetail entity={entity} commands={commands.fan} />;
      case 'cover':
        return <CoverDetail entity={entity} commands={commands.cover} />;
      case 'media':
        return <MediaDetail entity={entity} commands={commands.media} grouping={mediaGrouping} />;
      case 'switch':
        return (
          <>
            <PowerButton
              isOn={presentation.isOn}
              onLabel={t('compact.detail.turnOn')}
              offLabel={t('compact.detail.turnOff')}
              onClick={commands.toggleSwitch}
            />
            {consumptionId && consumption ? (
              <DetailSection title={t('detailExtras.consumption')}>
                <SensorDetail entityId={consumptionId} entity={consumption} history={consumptionHistory} />
              </DetailSection>
            ) : null}
          </>
        );
      case 'vacuum':
        return commands.vacuum ? (
          <VacuumDetail entity={entity} commands={commands.vacuum} battery={related.battery?.level} name={presentation.name} />
        ) : null;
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

  const extras = (
    <>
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
    </>
  );
  const extraCount = toggles.length + (commands.related ? settings.length : 0) + shownReadings.length;

  return (
    <>
      {panel}
      {foldExtras && extraCount > 0 ? (
        <details className="cx-detail-more" data-testid="detail-more">
          <summary className="cx-detail-more__summary">{t('compact.detail.more', { count: extraCount })}</summary>
          <div className="cx-detail cx-detail-more__body">{extras}</div>
        </details>
      ) : (
        extras
      )}
    </>
  );
}

// A device's detail as a sheet: its controls, and for administrators its
// name and its room.
export function CompactDeviceSheet({ roomName, onClose, room, onRename, ...content }: CompactDeviceSheetProps) {
  const { t, formatNumber } = useI18n();
  const { widget, states } = content;
  const presentation = describeTile(widget, states[widget.entityId], t, (value, options) => formatNumber(value, options));
  const subtitle = roomName ? `${roomName} · ${presentation.status}` : presentation.status;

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
        <DeviceDetailContent {...content} />
        {onRename ? <NameField key={widget.entityId} name={presentation.name} onRename={onRename} /> : null}
        {room ? <RoomPicker room={room} /> : null}
      </div>
    </DetailSheet>
  );
}

// The device's name in Home Assistant, changeable in place: it shows as saved
// only once Home Assistant accepted it.
function NameField({ name, onRename }: { name: string; onRename: (name: string) => Promise<boolean> }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const next = draft.trim();
  const changed = next.length > 0 && next !== name;

  return (
    <DetailSection title={t('compact.detail.name')}>
      <form
        className="cx-room-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!changed || saving) return;
          setSaving(true);
          setFailed(false);
          void onRename(next).then((saved) => {
            setSaving(false);
            setFailed(!saved);
          });
        }}
      >
        <input
          className="cx-room-select"
          value={draft}
          maxLength={120}
          autoComplete="off"
          aria-label={t('compact.detail.name')}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="ui-button" disabled={!changed || saving}>
          {t('compact.detail.nameSave')}
        </button>
      </form>
      {failed ? <p className="cx-room-note cx-room-note--error">{t('compact.detail.roomFailed')}</p> : null}
    </DetailSection>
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
