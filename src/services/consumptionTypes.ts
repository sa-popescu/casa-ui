/**
 * The shapes behind the Consumption page: the configuration (which entities
 * the user pointed it at) and the readings Home Assistant reports for them.
 * Types only, shared by the configuration hook, its editor, the main board and
 * the page.
 */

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
