/**
 * Where the energy insights take their numbers from, in order of preference:
 * 1. the Energy dashboard (energy/get_prefs): the grid meter, solar, batteries
 *    and the individual devices the owner set up there;
 * 2. otherwise the plugs configured on the Consumption page: each plug's
 *    energy counter when it keeps statistics, else its power sensor's hourly
 *    mean turned into energy (W x h). Those are marked as estimated.
 */
import { STATISTICS_UNITS, type EnergyPrefs, type StatisticMetadata } from './energyStatisticsProtocol';

export type EnergySeriesKind = 'energy' | 'power';
export type EnergySeriesRef = { statisticId: string; kind: EnergySeriesKind };

export type EnergyDeviceSource = {
  id: string;
  name: string;
  /** Where its energy comes from; null when nothing it has keeps statistics. */
  series: EnergySeriesRef | null;
  /** A power statistic (hourly means), for "on longer than usual". */
  powerStatisticId: string | null;
  /** A live power sensor, for "right now". */
  powerEntityId: string | null;
  /** False for an Energy dashboard device that is part of another one. */
  countsInTotal: boolean;
};

export type EnergySources = {
  mode: 'energy_dashboard' | 'devices';
  /** The house meter; null means the total is the sum of the devices. */
  grid: {
    imports: string[];
    exports: string[];
    solar: string[];
    batteryOut: string[];
    batteryIn: string[];
  } | null;
  /** The Energy dashboard's own cost statistics, one per grid import, or empty. */
  costStatisticIds: string[];
  devices: EnergyDeviceSource[];
  /** Grid power meters from the Energy dashboard, for "right now". */
  housePowerEntityIds: string[];
};

/** The part of a Consumption card the energy insights read. */
export type EnergyCardInput = {
  id: string;
  label: string;
  powerEntityId: string;
  todayEnergyEntityId: string;
  monthEnergyEntityId: string;
};

export type ResolveEnergySourcesInput = {
  prefs: EnergyPrefs | null;
  costSensors: Record<string, string>;
  cards: readonly EnergyCardInput[];
  /** null when Home Assistant could not list its statistics: the cards are trusted as configured. */
  metadata: readonly StatisticMetadata[] | null;
  /** friendly_name by entity id, and which entities exist at all. */
  entityNames: Readonly<Record<string, string>>;
};

function metadataIndex(metadata: readonly StatisticMetadata[] | null) {
  return metadata ? new Map(metadata.map((entry) => [entry.statisticId, entry])) : null;
}

function makeStatisticChecks(index: Map<string, StatisticMetadata> | null) {
  const isEnergy = (id: string) => {
    if (!id) return false;
    if (!index) return true;
    const entry = index.get(id);
    if (!entry || !entry.hasSum) return false;
    return entry.unitClass === 'energy' || (entry.unit !== null && STATISTICS_UNITS.energy.includes(entry.unit));
  };
  const isPower = (id: string) => {
    if (!id) return false;
    if (!index) return true;
    const entry = index.get(id);
    if (!entry || !entry.hasMean) return false;
    return entry.unitClass === 'power' || (entry.unit !== null && STATISTICS_UNITS.power.includes(entry.unit));
  };
  return { isEnergy, isPower };
}

function cardDevices(
  cards: readonly EnergyCardInput[],
  checks: ReturnType<typeof makeStatisticChecks>,
  entityNames: Readonly<Record<string, string>>,
): EnergyDeviceSource[] {
  const devices: EnergyDeviceSource[] = [];
  for (const card of cards) {
    const power = card.powerEntityId.trim();
    // The month counter first: it resets less often than the daily one.
    const energyId = [card.monthEnergyEntityId.trim(), card.todayEnergyEntityId.trim()].find(checks.isEnergy) ?? '';
    const powerIsStatistic = checks.isPower(power);
    const series: EnergySeriesRef | null = energyId
      ? { statisticId: energyId, kind: 'energy' }
      : powerIsStatistic
        ? { statisticId: power, kind: 'power' }
        : null;
    const ownIds = [power, card.todayEnergyEntityId.trim(), card.monthEnergyEntityId.trim()].filter(Boolean);
    const exists = ownIds.some((id) => id in entityNames);
    if (!series && !exists) continue;
    const name =
      card.label.trim() ||
      ownIds.map((id) => entityNames[id]).find((value) => typeof value === 'string' && value.trim()) ||
      ownIds[0] ||
      card.id;
    devices.push({
      id: card.id,
      name,
      series,
      powerStatisticId: powerIsStatistic ? power : null,
      powerEntityId: power || null,
      countsInTotal: true,
    });
  }
  return devices;
}

export function resolveEnergySources({
  prefs,
  costSensors,
  cards,
  metadata,
  entityNames,
}: ResolveEnergySourcesInput): EnergySources {
  const index = metadataIndex(metadata);
  const checks = makeStatisticChecks(index);
  const fromCards = cardDevices(cards, checks, entityNames);
  if (!prefs) {
    return { mode: 'devices', grid: null, costStatisticIds: [], devices: fromCards, housePowerEntityIds: [] };
  }

  const imports = prefs.gridImports.map((flow) => flow.statEnergyFrom);
  const hasMeter = imports.length > 0 || prefs.solar.length > 0 || prefs.batteryOut.length > 0;
  const costIds = prefs.gridImports.map((flow) => flow.statCost ?? costSensors[flow.statEnergyFrom] ?? null);
  const prefsDevices: EnergyDeviceSource[] = prefs.devices.map((device) => ({
    id: device.statConsumption,
    name:
      device.name ??
      entityNames[device.statConsumption] ??
      index?.get(device.statConsumption)?.name ??
      device.statConsumption,
    series: { statisticId: device.statConsumption, kind: 'energy' },
    powerStatisticId: device.statRate && checks.isPower(device.statRate) ? device.statRate : null,
    powerEntityId: device.statRate,
    countsInTotal: device.includedInStat === null,
  }));
  return {
    mode: 'energy_dashboard',
    grid: hasMeter
      ? {
          imports,
          exports: prefs.gridExports,
          solar: prefs.solar,
          batteryOut: prefs.batteryOut,
          batteryIn: prefs.batteryIn,
        }
      : null,
    // A cost for some imports only would understate the bill, so it is all or nothing.
    costStatisticIds: costIds.length > 0 && costIds.every(Boolean) ? (costIds as string[]) : [],
    // An Energy dashboard without individual devices still has the plugs.
    devices: prefsDevices.length > 0 ? prefsDevices : fromCards,
    housePowerEntityIds: prefs.gridPower,
  };
}

/** Every statistic a report of these sources reads. */
export function sourceStatisticIds(sources: EnergySources, includeCosts: boolean) {
  const ids = new Set<string>();
  if (sources.grid) {
    for (const list of Object.values(sources.grid)) list.forEach((id) => ids.add(id));
  }
  for (const device of sources.devices) {
    if (device.series) ids.add(device.series.statisticId);
  }
  if (includeCosts) sources.costStatisticIds.forEach((id) => ids.add(id));
  return [...ids].sort();
}

export function hasEnergySeries(sources: EnergySources) {
  return sources.grid !== null || sources.devices.some((device) => device.series !== null);
}
