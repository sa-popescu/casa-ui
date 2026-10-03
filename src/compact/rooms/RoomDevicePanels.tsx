import { useEffect, useState, type CSSProperties } from 'react';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { fetchEntityHistory, type HaApiCaller } from '../../services/haHistory';
import type { Widget } from '../../types/dashboardModels';
import type { HaEntityStateMap } from '../../types/ha';
import { DeviceDetailContent } from '../detail/CompactDeviceSheet';
import { useDeviceDetailEnvironment } from '../detail/DeviceDetailContext';
import { SensorDetail } from '../detail/SensorDetail';
import { describeTile } from '../home/tileModel';
import { buildRoomTileWidget } from './roomTileModel';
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
    <article className="cx-room-panel" aria-label={title} data-testid={`room-ambient-${entityId}`}>
      <h3 className="cx-room-panel__caption">{title}</h3>
      <div className="cx-detail">
        <SensorDetail entityId={entityId} entity={entity} history={history} />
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
export function RoomDevicePanels({ entityIds, ambient, states, nameOf, onOpen, disabled = false }: RoomDevicePanelsProps) {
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
  if (sensors.length === 0 && devices.length === 0) return null;

  return (
    <section
      className="cx-room-panels"
      aria-label={t('roomPanels.label')}
      data-testid="room-device-panels"
      inert={disabled || undefined}
      style={{ '--cx-room-panel-columns': roomPanelColumns(sensors.length, devices.length) } as CSSProperties}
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
              />
            </div>
          </article>
        );
      })}
    </section>
  );
}
