// What the Rooms page says about a room at a glance: the line under its name
// with the temperature and humidity, the status chips of the header, and
// whether something in it needs attention first.
import { Lightbulb, Music2, Thermometer, type LucideIcon } from 'lucide-react';
import type { RoomAmbientSensors } from '../../compact/rooms/RoomDevicePanels';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../types/ha';
import { toFiniteNumber } from '../../utils/values';
import { getEntityNumericValue, isEntityOn, isMediaEntityPlaying, isSecurityAlertEntity } from './entityStateModel';
import type { RoomEntityBuckets } from './roomsTypes';

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

export type RoomStatusChip = { id: string; icon: LucideIcon; value: string; label: string };

// Players that play come first.
export function sortPlayingFirst(mediaEntityIds: string[], haStates: HaEntityStateMap) {
  return [...mediaEntityIds].sort((left, right) => {
    const leftPlaying = isMediaEntityPlaying(haStates[left]);
    const rightPlaying = isMediaEntityPlaying(haStates[right]);
    if (leftPlaying === rightPlaying) {
      return 0;
    }
    return leftPlaying ? -1 : 1;
  });
}

// An unlocked lock, an open cover, or a sensor that reports motion or a problem.
export function hasRoomSecurityAlert(
  buckets: Pick<RoomEntityBuckets, 'locks' | 'covers' | 'sensors'>,
  haStates: HaEntityStateMap,
) {
  return (
    buckets.locks.some((entityId) => isEntityOn(entityId, haStates[entityId])) ||
    buckets.covers.some((entityId) => isEntityOn(entityId, haStates[entityId])) ||
    buckets.sensors.some((entityId) => isSecurityAlertEntity(entityId, haStates[entityId]))
  );
}

export function formatRoomAmbientSubtitle({
  ambient,
  area,
  panelEntityIds,
  haStates,
  formatNumber,
  formatTemperature,
  rt,
}: {
  ambient: RoomAmbientSensors;
  area: HaArea | null;
  panelEntityIds: string[];
  haStates: HaEntityStateMap;
  formatNumber: FormatNumber;
  formatTemperature: (value: number) => string;
  rt: RoomsTranslator;
}) {
  // The sensors the panels below draw (found in the room when Home
  // Assistant's area names none), else the ones the area names.
  const temperatureEntityId = ambient.temperature ?? area?.temperature_entity_id ?? null;
  const humidityEntityId = ambient.humidity ?? area?.humidity_entity_id ?? null;
  // No thermometer in the room: what its air conditioner or thermostat measures.
  const climateTemperature = panelEntityIds
    .filter((entityId) => entityId.startsWith('climate.'))
    .map((entityId) => Number(haStates[entityId]?.rawAttributes?.current_temperature))
    .find((value) => Number.isFinite(value));
  const temperatureValue =
    (temperatureEntityId ? getEntityNumericValue(haStates[temperatureEntityId]) : undefined) ?? climateTemperature;
  const humidityValue = humidityEntityId ? getEntityNumericValue(haStates[humidityEntityId]) : undefined;
  const temperatureLabel = typeof temperatureValue === 'number' ? formatTemperature(temperatureValue) : null;
  const humidityLabel = typeof humidityValue === 'number' ? `${formatNumber(humidityValue, { maximumFractionDigits: 0 })}%` : null;

  if (temperatureLabel && humidityLabel) {
    return rt('ambientBoth', { temperature: temperatureLabel, humidity: humidityLabel });
  }
  if (temperatureLabel) {
    return rt('ambientTemperature', { temperature: temperatureLabel });
  }
  if (humidityLabel) {
    return rt('ambientHumidity', { humidity: humidityLabel });
  }
  return rt('noSensor');
}

// A chip for each of: a climate device that runs (with what it measures), a
// player that plays, and the lights that are on.
export function buildRoomStatusChips({
  climateEntityIds,
  lightEntityIds,
  haStates,
  isAnyMediaActive,
  formatTemperature,
  rt,
}: {
  climateEntityIds: string[];
  lightEntityIds: string[];
  haStates: HaEntityStateMap;
  isAnyMediaActive: boolean;
  formatTemperature: (value: number) => string;
  rt: RoomsTranslator;
}) {
  const chips: RoomStatusChip[] = [];
  const activeClimateId = climateEntityIds.find((entityId) => {
    const state = `${haStates[entityId]?.state ?? ''}`.trim().toLowerCase();
    return state !== '' && state !== 'off';
  });
  if (activeClimateId) {
    const entity = haStates[activeClimateId];
    const current = toFiniteNumber(entity?.currentValue) ?? toFiniteNumber(entity?.rawAttributes?.current_temperature);
    chips.push({
      id: 'climate',
      icon: Thermometer,
      value: current !== undefined ? formatTemperature(current) : rt('stateOnMasculine'),
      label: rt('climate'),
    });
  }
  if (isAnyMediaActive) {
    chips.push({ id: 'media', icon: Music2, value: rt('statePlaying'), label: rt('domainMedia') });
  }
  const activeLightCount = lightEntityIds.filter((entityId) => isEntityOn(entityId, haStates[entityId])).length;
  if (activeLightCount > 0) {
    chips.push({
      id: 'lights',
      icon: Lightbulb,
      value: activeLightCount === 1 ? rt('lightsOnOne') : rt('lightsOnMany', { count: activeLightCount }),
      label: rt('lights'),
    });
  }
  return chips;
}
