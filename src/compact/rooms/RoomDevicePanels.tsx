import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { fetchEntityHistory, type HaApiCaller } from '../../services/haHistory';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { DeviceDetailContent } from '../detail/CompactDeviceSheet';
import { DetailSection, ReadingList, ToggleList } from '../detail/DetailParts';
import { useDeviceDetailEnvironment, type DeviceDetailEnvironment } from '../detail/DeviceDetailContext';
import { SettingList } from '../detail/DeviceParts';
import { findRelatedEntities, indexEntityRegistry, withoutDeviceName } from '../detail/relatedEntities';
import { SensorDetail } from '../detail/SensorDetail';
import { describeTile } from '../home/tileModel';
import { buildRoomTileWidget, type RoomActionAppliance } from './roomTileModel';
import '../detail/detail.css';
import './roomPanels.css';

// The devices a room shows with their controls in place: the ones people
// adjust rather than switch (a temperature, a speed, a mode).
const PANEL_KIND_BY_DOMAIN: Record<string, Widget['kind']> = {
  climate: 'climate',
  fan: 'fan',
  humidifier: 'humidifier',
  water_heater: 'water_heater',
  vacuum: 'vacuum',
  cover: 'cover',
};

// How tall a panel is next to a reading, roughly: a reading is a number and a
// line, an appliance has its control, its modes and its settings.
const READING_WEIGHT = 1;
const DEVICE_WEIGHT = 2.5;

/**
 * How many columns the panels fill without leaving one empty: the panels are
 * poured into columns of even height, so two readings stack beside one
 * appliance and three appliances stand side by side.
 */
export function roomPanelColumns(readings: number, devices: number): number {
  const total = readings * READING_WEIGHT + devices * DEVICE_WEIGHT;
  const tallest = devices > 0 ? DEVICE_WEIGHT : READING_WEIGHT;
  return Math.max(1, Math.min(readings + devices, Math.round(total / tallest)));
}

export function roomPanelKind(entityId: string): Widget['kind'] | undefined {
  return PANEL_KIND_BY_DOMAIN[entityId.split('.')[0]!];
}

/** What the room measures: the temperature and humidity sensors to draw large. */
export type RoomAmbientSensors = { temperature?: string; humidity?: string };

type RoomDevicePanelsProps = {
  // The room's appliances, in the order to draw them.
  entityIds: string[];
  // Devices drawn as a panel of actions (see selectRoomActionAppliances).
  appliances?: RoomActionAppliance[];
  ambient: RoomAmbientSensors;
  states: HaEntityStateMap;
  nameOf: (entityId: string) => string;
  // Opens the device's full detail (its name, its room, everything else).
  onOpen?: (entityId: string) => void;
  // Controls stay as they are while editing or offline.
  disabled?: boolean;
};

// A reading's last day, asked once per sensor and kept by the history cache.
function useLastDay(callApi: HaApiCaller | undefined, entityId: string | undefined) {
  const [values, setValues] = useState<{ entityId: string; values: number[] } | null>(null);
  useEffect(() => {
    if (!callApi || !entityId) return undefined;
    let cancelled = false;
    fetchEntityHistory(callApi, entityId).then(
      (result) => {
        if (!cancelled) setValues({ entityId, values: result.points.map((point) => point.value) });
      },
      () => {
        if (!cancelled) setValues({ entityId, values: [] });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [callApi, entityId]);
  return values && values.entityId === entityId ? values.values : undefined;
}

function AmbientPanel({ entityId, title, states, callApi }: { entityId: string; title: string; states: HaEntityStateMap; callApi?: HaApiCaller }) {
  const entity = states[entityId];
  const history = useLastDay(callApi, entityId);
  if (!entity) return null;
  return (
    <article className="cx-room-panel cx-room-panel--reading" aria-label={title} data-testid={`room-ambient-${entityId}`}>
      <h3 className="cx-room-panel__caption">{title}</h3>
      <div className="cx-detail">
        <SensorDetail entityId={entityId} entity={entity} history={history} />
      </div>
    </article>
  );
}

// How long an action waits for its second tap, and how long it says it was sent.
const ACTION_ARMED_MS = 4000;
const ACTION_SENT_MS = 2500;

// One of an appliance's actions. It moves something in the house (a litter
// box turns, a feeder serves), so a stray touch only arms it: the second tap
// sends it.
function PanelAction({ label, onPress }: { label: string; onPress: () => void }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<'idle' | 'armed' | 'sent'>('idle');
  useEffect(() => {
    if (phase === 'idle') return undefined;
    const timer = window.setTimeout(() => setPhase('idle'), phase === 'armed' ? ACTION_ARMED_MS : ACTION_SENT_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const press = () => {
    if (phase !== 'armed') {
      setPhase('armed');
      return;
    }
    onPress();
    setPhase('sent');
  };
  return (
    <button type="button" className="cx-room-panel__action" data-phase={phase} aria-label={label} onClick={press}>
      {phase === 'sent' ? <Check size={16} aria-hidden="true" /> : null}
      <span className="cx-room-panel__action-label">{label}</span>
      {/* Always in the page, so the change is announced when it comes. */}
      <span className="cx-room-panel__action-hint" role="status">
        {phase === 'armed' ? t('roomPanels.confirm') : phase === 'sent' ? t('roomPanels.sent') : ''}
      </span>
    </button>
  );
}

type AppliancePanelProps = {
  appliance: RoomActionAppliance;
  environment: DeviceDetailEnvironment;
  states: HaEntityStateMap;
  nameOf: (entityId: string) => string;
  onOpen?: (entityId: string) => void;
};

// A device known by its buttons: its actions first, then what its detail
// shows of the rest of the device (its switches, its settings, its readings).
function AppliancePanel({ appliance, environment, states, nameOf, onOpen }: AppliancePanelProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const { entityRegistry, deviceRegistry } = environment;
  const buttonIds = appliance.buttonIds.filter((entityId) => states[entityId] !== undefined);
  const firstButtonId = buttonIds[0];
  const device = deviceRegistry.find((entry) => entry.id === appliance.deviceId);
  const name = device?.nameByUser || device?.name || (firstButtonId ? nameOf(firstButtonId) : '');
  const buttonKey = buttonIds.join('|');
  const related = useMemo(() => {
    if (!firstButtonId) return null;
    const actions = new Set(buttonKey.split('|'));
    return findRelatedEntities({
      entityId: firstButtonId,
      entityRegistry,
      deviceRegistry,
      states,
      format: (value, options) => formatNumber(value, options),
      t,
      formatDate,
      // The actions are drawn as buttons above, not again among the settings.
      pick: (items) => items.filter((item) => !actions.has(item.entityId)),
    });
  }, [buttonKey, deviceRegistry, entityRegistry, firstButtonId, formatDate, formatNumber, states, t]);
  // The device's own word on whether something is wrong (a jammed motor, a
  // full drawer): diagnostic, so it is not among the readings.
  const problem = useMemo(() => {
    const siblings = indexEntityRegistry(entityRegistry).byDeviceId.get(appliance.deviceId) ?? [];
    const sensor = siblings.find(
      (entry) =>
        entry.entityId.startsWith('binary_sensor.') &&
        !entry.disabledBy &&
        (states[entry.entityId]?.rawAttributes?.device_class ?? entry.deviceClass) === 'problem',
    );
    const state = sensor ? states[sensor.entityId]?.state : undefined;
    return state === 'on' || state === 'off' ? state === 'on' : undefined;
  }, [appliance.deviceId, entityRegistry, states]);
  if (!firstButtonId || !related) return null;

  const commands = environment.commandsFor(buildRoomTileWidget(firstButtonId, 'action', name));
  const status = problem === undefined ? '' : t(problem ? 'roomPanels.problem' : 'roomPanels.noProblem');
  return (
    <article className="cx-room-panel cx-room-panel--device" aria-label={name} data-testid={`room-appliance-${appliance.deviceId}`}>
      <header className="cx-room-panel__header">
        <span className="cx-room-panel__icon" aria-hidden="true">
          <SlidersHorizontal size={20} strokeWidth={2} />
        </span>
        <span className="cx-room-panel__titles">
          <span className="cx-room-panel__name">{name}</span>
          {status ? <span className="cx-room-panel__status">{status}</span> : null}
        </span>
        {onOpen ? (
          <button
            type="button"
            className="cx-room-panel__open"
            onClick={() => onOpen(firstButtonId)}
            aria-label={t('roomPanels.open', { name })}
            title={t('roomPanels.open', { name })}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {commands.related ? (
        <div className="cx-room-panel__actions">
          {buttonIds.map((entityId) => (
            <PanelAction key={entityId} label={withoutDeviceName(nameOf(entityId), name)} onPress={() => commands.related?.onPress(entityId)} />
          ))}
        </div>
      ) : null}
      <div className="cx-detail">
        {related.toggles.length > 0 ? (
          <DetailSection title={t('compact.detail.options')}>
            <ToggleList items={related.toggles} onToggle={commands.toggleRelated} />
          </DetailSection>
        ) : null}
        {related.settings.length > 0 && commands.related ? (
          <DetailSection title={t('detailDevices.detail.settings')}>
            <SettingList items={related.settings} commands={commands.related} />
          </DetailSection>
        ) : null}
        {related.readings.length > 0 ? (
          <DetailSection title={t('compact.detail.readings')}>
            <ReadingList items={related.readings} />
          </DetailSection>
        ) : null}
      </div>
    </article>
  );
}

/**
 * The top of a room: what it measures (temperature, humidity, with their last
 * day) and its appliances with their controls in place, so the air
 * conditioner, the fan or the humidifier are adjusted without opening
 * anything. Each appliance shows what its detail shows: the main control, its
 * own switches and settings, its readings.
 */
export function RoomDevicePanels({ entityIds, appliances = [], ambient, states, nameOf, onOpen, disabled = false }: RoomDevicePanelsProps) {
  const { t, formatNumber } = useI18n();
  const environment = useDeviceDetailEnvironment();
  if (!environment) return null;
  const sensors = [
    ambient.temperature ? { entityId: ambient.temperature, title: t('roomPanels.temperature') } : null,
    ambient.humidity ? { entityId: ambient.humidity, title: t('roomPanels.humidity') } : null,
  ].filter((sensor): sensor is { entityId: string; title: string } => sensor !== null && states[sensor.entityId] !== undefined);
  const devices = entityIds.flatMap((entityId) => {
    const kind = roomPanelKind(entityId);
    return kind && states[entityId] ? [buildRoomTileWidget(entityId, kind, nameOf(entityId))] : [];
  });
  const shownAppliances = appliances.filter((appliance) => appliance.buttonIds.some((entityId) => states[entityId] !== undefined));
  if (sensors.length === 0 && devices.length === 0 && shownAppliances.length === 0) return null;

  return (
    // The frame is what the layout measures: one column wide, the panels are
    // a plain list (see roomPanels.css).
    <div className="cx-room-panels-frame">
      <section
        className="cx-room-panels"
        aria-label={t('roomPanels.label')}
        data-testid="room-device-panels"
        inert={disabled || undefined}
        style={{ '--cx-room-panel-columns': roomPanelColumns(sensors.length, devices.length + shownAppliances.length) } as CSSProperties}
      >
        {sensors.map((sensor) => (
          <AmbientPanel key={sensor.entityId} entityId={sensor.entityId} title={sensor.title} states={states} callApi={environment.callApi} />
        ))}
        {devices.map((widget) => {
          const presentation = describeTile(widget, states[widget.entityId], t, (value, options) => formatNumber(value, options));
          const Icon = presentation.icon;
          return (
            <article key={widget.entityId} className="cx-room-panel cx-room-panel--device" aria-label={presentation.name} data-testid={`room-panel-${widget.entityId}`}>
              <header className="cx-room-panel__header">
                <span className="cx-room-panel__icon cx-tone" data-tone={presentation.tone} aria-hidden="true">
                  <Icon size={20} strokeWidth={2} />
                </span>
                <span className="cx-room-panel__titles">
                  <span className="cx-room-panel__name">{presentation.name}</span>
                  <span className="cx-room-panel__status">{presentation.status}</span>
                </span>
                {onOpen ? (
                  <button
                    type="button"
                    className="cx-room-panel__open"
                    onClick={() => onOpen(widget.entityId)}
                    aria-label={t('roomPanels.open', { name: presentation.name })}
                    title={t('roomPanels.open', { name: presentation.name })}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                ) : null}
              </header>
              <div className="cx-detail">
                <DeviceDetailContent
                  widget={widget}
                  states={states}
                  entityRegistry={environment.entityRegistry}
                  deviceRegistry={environment.deviceRegistry}
                  commands={environment.commandsFor(widget)}
                  callApi={environment.callApi}
                  foldExtras
                />
              </div>
            </article>
          );
        })}
        {shownAppliances.map((appliance) => (
          <AppliancePanel key={appliance.deviceId} appliance={appliance} environment={environment} states={states} nameOf={nameOf} onOpen={onOpen} />
        ))}
      </section>
    </div>
  );
}
