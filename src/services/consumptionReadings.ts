/**
 * Turns the Consumption configuration and Home Assistant's states into the
 * readings the page shows: the building account and the plugs ranked by what
 * they draw, and whether any of it holds a real value.
 */
import type { HaEntityState, HaEntityStateMap } from '../types/ha';
import { resolveSensorDisplayPrecision } from '../utils/sensorValue';
import { toFiniteNumber } from '../utils/values';
import {
  EBLOC_ATTRIBUTE,
  parseIndexMeasurement,
  parseMonetaryAmount,
  parseSubmittedFlag,
  readAttributeNumber,
  readAttributeText,
  readPayments,
} from './consumptionEbloc';
import type {
  BuildingAccountData,
  ConsumptionDashboardData,
  ConsumptionEntityConfig,
  MeasuredApplianceConfig,
  MeasuredApplianceReading,
  Measurement,
} from './consumptionTypes';

/** Watts per unit, for ranking plugs that report on different scales. */
const POWER_UNIT_IN_WATTS: Record<string, number> = {
  mW: 0.001,
  W: 1,
  kW: 1_000,
  MW: 1_000_000,
};

function findEntity(states: HaEntityStateMap, entityId: string): HaEntityState | undefined {
  const normalizedId = entityId.trim();
  if (!normalizedId) {
    return undefined;
  }
  return states[normalizedId];
}

/**
 * Reads one numeric measurement together with its unit. Returns null whenever
 * there is nothing real to show: no entity id configured, the entity is unknown
 * to Home Assistant, or its state is not a number (`unavailable`, `unknown`, an
 * empty string).
 */
function resolveMeasurement(states: HaEntityStateMap, entityId: string): Measurement | null {
  const entity = findEntity(states, entityId);
  if (!entity) {
    return null;
  }

  const value = toFiniteNumber(entity.numericValue) ?? toFiniteNumber(entity.state);
  if (value === undefined) {
    return null;
  }

  return {
    value,
    unit: entity.unit?.trim() ?? '',
    precision: resolveSensorDisplayPrecision(undefined, entity.rawAttributes, entity.unit),
  };
}

/**
 * Ranks by real power. A unit the table does not know cannot be compared, so it
 * is not converted into one: those rows sort last instead of being guessed at.
 */
export function measurementInWatts(measurement: Measurement | null): number | null {
  if (measurement === null) {
    return null;
  }
  const scale = POWER_UNIT_IN_WATTS[measurement.unit];
  if (scale === undefined) {
    return null;
  }
  return measurement.value * scale;
}

function resolveApplianceName(config: MeasuredApplianceConfig, entity: HaEntityState | undefined): string {
  const chosen = config.label.trim();
  if (chosen) {
    return chosen;
  }
  const friendlyName = entity?.rawAttributes?.friendly_name;
  if (typeof friendlyName === 'string' && friendlyName.trim()) {
    return friendlyName.trim();
  }
  return config.powerEntityId.trim() || config.id;
}

function buildBuildingAccount(
  config: ConsumptionEntityConfig,
  states: HaEntityStateMap,
): BuildingAccountData | null {
  const account = findEntity(states, config.buildingAccountEntityId);
  const meterIndex = findEntity(states, config.buildingMeterIndexEntityId);
  const paymentsEntity = findEntity(states, config.buildingPaymentsEntityId);

  if (!account && !meterIndex && !paymentsEntity) {
    // Not a single e-bloc entity is present, so there is no building account to
    // describe. An empty shell of nulls would look like a configured account.
    return null;
  }

  const accountAttributes = account?.rawAttributes;
  const meterAttributes = meterIndex?.rawAttributes;

  return {
    clientCode: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.clientCode),
    apartment: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.apartment),
    declaredPeople: readAttributeNumber(accountAttributes, EBLOC_ATTRIBUTE.declaredPeople),
    outstandingAmount: parseMonetaryAmount(readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.outstanding)),
    paymentDueDate: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.paymentDueDate),
    billedMonth: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.billedMonth),
    oldestUnpaidMonth: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.oldestUnpaidMonth),
    meterReadingSubmitted: parseSubmittedFlag(readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.meterSubmitted)),
    meterReadingOpensOn: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.readingOpensOn),
    meterReadingClosesOn: readAttributeText(accountAttributes, EBLOC_ATTRIBUTE.readingClosesOn),
    previousMeterIndex: parseIndexMeasurement(readAttributeText(meterAttributes, EBLOC_ATTRIBUTE.previousIndex)),
    newMeterIndex: parseIndexMeasurement(readAttributeText(meterAttributes, EBLOC_ATTRIBUTE.newIndex)),
    payments: readPayments(paymentsEntity?.rawAttributes),
  };
}

function buildAppliances(
  config: ConsumptionEntityConfig,
  states: HaEntityStateMap,
): MeasuredApplianceReading[] {
  const readings: MeasuredApplianceReading[] = [];

  for (const appliance of config.appliances) {
    const powerEntity = findEntity(states, appliance.powerEntityId);
    const power = resolveMeasurement(states, appliance.powerEntityId);
    const todayEnergy = resolveMeasurement(states, appliance.todayEnergyEntityId);
    const monthEnergy = resolveMeasurement(states, appliance.monthEnergyEntityId);

    const hasAnyEntity =
      Boolean(powerEntity) ||
      Boolean(findEntity(states, appliance.todayEnergyEntityId)) ||
      Boolean(findEntity(states, appliance.monthEnergyEntityId));
    if (!hasAnyEntity) {
      // Nothing this appliance points at exists here. Listing it would put a row
      // of dashes on the page for a device the home does not have.
      continue;
    }

    readings.push({
      id: appliance.id,
      name: resolveApplianceName(appliance, powerEntity),
      powerEntityId: appliance.powerEntityId.trim(),
      power,
      todayEnergy,
      monthEnergy,
    });
  }

  // Ranked by what they are drawing right now. Rows without a comparable power
  // reading keep their configured order at the end rather than being ranked on
  // a number nobody measured.
  return readings.sort((left, right) => {
    const leftWatts = measurementInWatts(left.power);
    const rightWatts = measurementInWatts(right.power);
    if (leftWatts === null && rightWatts === null) {
      return 0;
    }
    if (leftWatts === null) {
      return 1;
    }
    if (rightWatts === null) {
      return -1;
    }
    return rightWatts - leftWatts;
  });
}

export function createConsumptionDashboardData(
  config: ConsumptionEntityConfig,
  states: HaEntityStateMap,
): ConsumptionDashboardData {
  return {
    building: buildBuildingAccount(config, states),
    appliances: buildAppliances(config, states),
  };
}

/**
 * What an installation without any of these entities starts from: nothing is
 * known, so nothing is shown. There is deliberately no set of sample values.
 */
export const EMPTY_CONSUMPTION_DATA: ConsumptionDashboardData = {
  building: null,
  appliances: [],
};

export function hasBuildingAccountReading(building: BuildingAccountData | null): boolean {
  if (!building) {
    return false;
  }
  if (building.payments.length > 0) {
    return true;
  }
  return Object.entries(building).some(([key, value]) => key !== 'payments' && value !== null);
}

export function hasApplianceReading(appliance: MeasuredApplianceReading): boolean {
  return appliance.power !== null || appliance.todayEnergy !== null || appliance.monthEnergy !== null;
}

export function hasAnyConsumptionReading(data: ConsumptionDashboardData): boolean {
  return hasBuildingAccountReading(data.building) || data.appliances.some(hasApplianceReading);
}
