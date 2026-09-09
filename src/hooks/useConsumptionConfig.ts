import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MockEntityState, MockEntityStateMap } from '../types/ha';
import { resolveSensorDisplayPrecision } from '../utils/sensorValue';

/**
 * v2 replaces the solar / grid / battery / EV / water-goal model of v1. A stored
 * v1 blob describes entities this page no longer reads, so the key is bumped
 * rather than migrated: there is nothing in it worth carrying over.
 */
const STORAGE_KEY = 'ha.dashboard.consumption.config.v2';

export type ConsumptionCardId = 'building' | 'appliances';

/** The single-entity fields, the ones the editor can set from a text field. */
export type ConsumptionEntityField =
  | 'buildingAccountEntityId'
  | 'buildingMeterIndexEntityId'
  | 'buildingPaymentsEntityId';

/** The per-appliance fields, edited row by row rather than as a flat record. */
export type MeasuredApplianceField = 'label' | 'powerEntityId' | 'todayEnergyEntityId' | 'monthEnergyEntityId';

export type MeasuredApplianceConfig = {
  /** Stable across edits and reordering, so React keys and edits do not swap. */
  id: string;
  /** A name the user chose. Empty means "use the name Home Assistant gives it". */
  label: string;
  powerEntityId: string;
  todayEnergyEntityId: string;
  monthEnergyEntityId: string;
};

export type ConsumptionEntityConfig = {
  /** e-bloc account sensor: client code, outstanding balance, reading window. */
  buildingAccountEntityId: string;
  /** e-bloc meter index sensor: the index reported to the association. */
  buildingMeterIndexEntityId: string;
  /** e-bloc receipts sensor: the payments already made. */
  buildingPaymentsEntityId: string;
  /** Plugs that measure real power, in the order the user arranged them. */
  appliances: MeasuredApplianceConfig[];
};

/**
 * A number that was measured, with the unit the entity itself reports and the
 * precision Home Assistant suggests for it. The unit is never assumed: a plug
 * reporting mA and one reporting A are shown as they report.
 */
export type Measurement = {
  value: number;
  unit: string;
  precision: number;
};

/** An amount with the currency the source stated. No currency is ever inferred. */
export type MonetaryAmount = {
  value: number;
  currency: string;
};

export type BuildingPayment = {
  receiptNumber: string | null;
  /** The date exactly as the portal reported it, ISO `YYYY-MM-DD` in practice. */
  date: string | null;
  amount: MonetaryAmount | null;
};

/**
 * What the building administration portal says about this apartment. Every
 * field is nullable: the e-bloc integration writes the literal string
 * `Necunoscut` (unknown) or an empty string wherever the portal returned
 * nothing, and both mean "not known", never zero.
 */
export type BuildingAccountData = {
  clientCode: string | null;
  apartment: string | null;
  declaredPeople: number | null;
  outstandingAmount: MonetaryAmount | null;
  paymentDueDate: string | null;
  billedMonth: string | null;
  oldestUnpaidMonth: string | null;
  /**
   * Whether the meter index was already sent for this cycle. The integration
   * collapses "not sent" and "not known" into the same `Nu`, so a false here
   * means "the portal did not confirm a reading", not "the user forgot".
   */
  meterReadingSubmitted: boolean | null;
  meterReadingOpensOn: string | null;
  meterReadingClosesOn: string | null;
  previousMeterIndex: Measurement | null;
  newMeterIndex: Measurement | null;
  payments: BuildingPayment[];
};

export type MeasuredApplianceReading = {
  id: string;
  /** Falls back to the entity id, so a row is never nameless or invented. */
  name: string;
  powerEntityId: string;
  power: Measurement | null;
  todayEnergy: Measurement | null;
  monthEnergy: Measurement | null;
};

/**
 * Every field is nullable on purpose. `null` means "no entity is configured for
 * this reading, or the configured entity is missing/unavailable in Home
 * Assistant". The page renders an empty placeholder for a null, so an
 * installation without these sensors can never be mistaken for a working one,
 * and a real measured zero stays visibly different from a missing value.
 */
export type ConsumptionDashboardData = {
  building: BuildingAccountData | null;
  appliances: MeasuredApplianceReading[];
};

/**
 * The e-bloc.ro integration names its attributes in Romanian, because that is
 * what the building portal returns. These are Home Assistant data keys, not
 * interface copy, so they are not translated and must match the integration
 * byte for byte.
 */
const EBLOC_ATTRIBUTE = {
  clientCode: 'Cod client',
  apartment: 'Apartament',
  declaredPeople: 'Persoane declarate',
  outstanding: 'Restanță de plată',
  paymentDueDate: 'Ultima zi de plată', // i18n-audit-ignore: e-bloc attribute name, not interface copy.
  meterSubmitted: 'Contor trimis',
  readingOpensOn: 'Începere citire contoare',
  readingClosesOn: 'Încheiere citire contoare',
  oldestUnpaidMonth: 'Luna cu datoria cea mai veche',
  billedMonth: 'Luna afișată',
  previousIndex: 'Index vechi',
  newIndex: 'Index nou',
  receiptCount: 'Număr total de chitanțe',
  receiptNumber: 'Chitanță',
  receiptDate: 'Data',
  receiptAmount: 'Sumă plătită',
} as const;

/** The integration's sentinel for "the portal returned nothing". */
const EBLOC_UNKNOWN = 'Necunoscut';
const EBLOC_YES = 'Da';
const EBLOC_NO = 'Nu';

/** Receipts are numbered from 1; this bounds the scan so a bad payload cannot loop. */
const MAX_TRACKED_RECEIPTS = 60;

/**
 * The plugs this apartment measures. They are starting points, exactly like the
 * generic ids the previous model shipped: on an installation without them every
 * field resolves to null and the appliance is left out entirely.
 */
const DEFAULT_APPLIANCES: MeasuredApplianceConfig[] = [
  {
    id: 'ozone-purifier',
    label: '',
    powerEntityId: 'sensor.socket_ozonepurifier_current_consumption',
    todayEnergyEntityId: 'sensor.socket_ozonepurifier_today_s_consumption',
    monthEnergyEntityId: 'sensor.socket_ozonepurifier_this_month_s_consumption',
  },
  {
    id: 'litter-box',
    label: '',
    powerEntityId: 'sensor.litiera_akos_power',
    todayEnergyEntityId: '',
    monthEnergyEntityId: '',
  },
  {
    id: 'air-filter',
    label: '',
    powerEntityId: 'sensor.light_air_base_filter_power',
    todayEnergyEntityId: '',
    monthEnergyEntityId: '',
  },
];

/**
 * The entity ids the e-bloc.ro integration creates. Unlike the appliance plugs
 * these are the same on every installation of that integration, so they are a
 * useful default rather than a guess.
 */
const DEFAULT_CONSUMPTION_CONFIG: ConsumptionEntityConfig = {
  buildingAccountEntityId: 'sensor.date_client',
  buildingMeterIndexEntityId: 'sensor.index_contor',
  buildingPaymentsEntityId: 'sensor.plati_si_chitante',
  appliances: DEFAULT_APPLIANCES,
};

/** Watts per unit, for ranking plugs that report on different scales. */
const POWER_UNIT_IN_WATTS: Record<string, number> = {
  mW: 0.001,
  W: 1,
  kW: 1_000,
  MW: 1_000_000,
};

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().replace(',', '.');
    if (!normalized) {
      return undefined;
    }
    const parsed = Number.parseFloat(normalized);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

/**
 * Reads an e-bloc attribute as text, mapping the integration's two ways of
 * saying "nothing" onto null so neither can reach the interface as a value.
 */
function readAttributeText(attributes: Record<string, unknown> | undefined, key: string): string | null {
  const raw = attributes?.[key];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed === EBLOC_UNKNOWN) {
    return null;
  }
  return trimmed;
}

function readAttributeNumber(attributes: Record<string, unknown> | undefined, key: string): number | null {
  const text = readAttributeText(attributes, key);
  if (text === null) {
    return null;
  }
  return toFiniteNumber(text) ?? null;
}

/**
 * Parses `"420.41 RON"`. The currency is taken from the string; a value with no
 * currency beside it is not turned into one, it is discarded.
 */
function parseMonetaryAmount(text: string | null): MonetaryAmount | null {
  if (text === null) {
    return null;
  }
  const match = /^(-?[\d\s.,]+?)\s*([A-Za-z]{2,5})$/.exec(text.trim());
  if (!match) {
    return null;
  }
  const value = toFiniteNumber(match[1].replace(/\s/g, ''));
  if (value === undefined) {
    return null;
  }
  return { value, currency: match[2] };
}

/**
 * Parses a meter index such as `"1234 mc"`, keeping the unit the integration
 * wrote. A bare number keeps an empty unit rather than acquiring one.
 */
function parseIndexMeasurement(text: string | null): Measurement | null {
  if (text === null) {
    return null;
  }
  const match = /^(-?[\d.,]+)\s*(.*)$/.exec(text.trim());
  if (!match) {
    return null;
  }
  const value = toFiniteNumber(match[1]);
  if (value === undefined) {
    return null;
  }
  const decimals = `${match[1]}`.split(/[.,]/)[1];
  return {
    value,
    unit: match[2].trim(),
    precision: decimals ? decimals.length : 0,
  };
}

function parseSubmittedFlag(text: string | null): boolean | null {
  if (text === EBLOC_YES) {
    return true;
  }
  if (text === EBLOC_NO) {
    return false;
  }
  return null;
}

function readPayments(attributes: Record<string, unknown> | undefined): BuildingPayment[] {
  const payments: BuildingPayment[] = [];
  for (let index = 1; index <= MAX_TRACKED_RECEIPTS; index += 1) {
    const receiptNumber = readAttributeText(attributes, `${EBLOC_ATTRIBUTE.receiptNumber} ${index}`);
    const date = readAttributeText(attributes, `${EBLOC_ATTRIBUTE.receiptDate} ${index}`);
    const amountText = readAttributeText(attributes, `${EBLOC_ATTRIBUTE.receiptAmount} ${index}`);
    if (receiptNumber === null && date === null && amountText === null) {
      // The receipts are a dense 1..n run, so the first gap is the end of them.
      break;
    }
    payments.push({ receiptNumber, date, amount: parseMonetaryAmount(amountText) });
  }
  return payments;
}

function findEntity(states: MockEntityStateMap, entityId: string): MockEntityState | undefined {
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
function resolveMeasurement(states: MockEntityStateMap, entityId: string): Measurement | null {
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

function resolveApplianceName(config: MeasuredApplianceConfig, entity: MockEntityState | undefined): string {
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
  states: MockEntityStateMap,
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
  states: MockEntityStateMap,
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
  states: MockEntityStateMap,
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

/**
 * Keeps a field the user deliberately cleared cleared. Only a missing or
 * non-string value falls back to the suggested entity id; an empty string is a
 * decision ("I have no such sensor") and must survive a reload.
 */
function normalizeConfigValue(value: unknown, fallback: string) {
  if (typeof value !== 'string') {
    return fallback;
  }
  return value.trim();
}

function normalizeStoredAppliance(value: unknown, index: number): MeasuredApplianceConfig | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const raw = value as Partial<MeasuredApplianceConfig>;
  const powerEntityId = typeof raw.powerEntityId === 'string' ? raw.powerEntityId.trim() : '';
  const todayEnergyEntityId = typeof raw.todayEnergyEntityId === 'string' ? raw.todayEnergyEntityId.trim() : '';
  const monthEnergyEntityId = typeof raw.monthEnergyEntityId === 'string' ? raw.monthEnergyEntityId.trim() : '';
  if (!powerEntityId && !todayEnergyEntityId && !monthEnergyEntityId) {
    // A row with no entity at all cannot describe anything; drop it rather than
    // restoring an empty card.
    return null;
  }
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `appliance-${index + 1}`,
    label: typeof raw.label === 'string' ? raw.label.trim() : '',
    powerEntityId,
    todayEnergyEntityId,
    monthEnergyEntityId,
  };
}

function readStoredConfig(): ConsumptionEntityConfig {
  if (typeof window === 'undefined') {
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    // Private browsing and blocked site data both throw here. The defaults are a
    // working starting point, so this is recoverable.
    console.warn('Consumption configuration could not be read from local storage.', error);
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  if (!raw) {
    return DEFAULT_CONSUMPTION_CONFIG;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ConsumptionEntityConfig>;
    const storedAppliances = Array.isArray(parsed.appliances)
      ? parsed.appliances
          .map((entry, index) => normalizeStoredAppliance(entry, index))
          .filter((entry): entry is MeasuredApplianceConfig => entry !== null)
      : null;

    return {
      buildingAccountEntityId: normalizeConfigValue(
        parsed.buildingAccountEntityId,
        DEFAULT_CONSUMPTION_CONFIG.buildingAccountEntityId,
      ),
      buildingMeterIndexEntityId: normalizeConfigValue(
        parsed.buildingMeterIndexEntityId,
        DEFAULT_CONSUMPTION_CONFIG.buildingMeterIndexEntityId,
      ),
      buildingPaymentsEntityId: normalizeConfigValue(
        parsed.buildingPaymentsEntityId,
        DEFAULT_CONSUMPTION_CONFIG.buildingPaymentsEntityId,
      ),
      // An empty list is a decision ("I removed every plug"), so only a missing
      // or malformed list falls back to the suggested plugs.
      appliances: storedAppliances ?? DEFAULT_CONSUMPTION_CONFIG.appliances,
    };
  } catch (error) {
    console.warn('Consumption configuration was not valid JSON; falling back to the defaults.', error);
    return DEFAULT_CONSUMPTION_CONFIG;
  }
}

export function useConsumptionConfig() {
  const [config, setConfig] = useState<ConsumptionEntityConfig>(readStoredConfig);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (error) {
      // The edit still applies for this session; only persistence is lost.
      console.warn('Consumption configuration could not be saved to local storage.', error);
    }
  }, [config]);

  const updateConfigField = useCallback((field: ConsumptionEntityField, value: string) => {
    setConfig((current) => ({
      ...current,
      [field]: value.trim(),
    }));
  }, []);

  const updateApplianceField = useCallback(
    (applianceId: string, field: MeasuredApplianceField, value: string) => {
      setConfig((current) => ({
        ...current,
        appliances: current.appliances.map((appliance) =>
          appliance.id === applianceId ? { ...appliance, [field]: value.trim() } : appliance,
        ),
      }));
    },
    [],
  );

  const addAppliance = useCallback(() => {
    setConfig((current) => ({
      ...current,
      appliances: [
        ...current.appliances,
        {
          id: `appliance-${Date.now()}`,
          label: '',
          powerEntityId: '',
          todayEnergyEntityId: '',
          monthEnergyEntityId: '',
        },
      ],
    }));
  }, []);

  const removeAppliance = useCallback((applianceId: string) => {
    setConfig((current) => ({
      ...current,
      appliances: current.appliances.filter((appliance) => appliance.id !== applianceId),
    }));
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(DEFAULT_CONSUMPTION_CONFIG);
  }, []);

  const memoizedConfig = useMemo(() => config, [config]);

  return {
    config: memoizedConfig,
    updateConfigField,
    updateApplianceField,
    addAppliance,
    removeAppliance,
    resetConfig,
  };
}

export { DEFAULT_CONSUMPTION_CONFIG };
