/**
 * The Consumption configuration an installation starts from, before the user
 * changes anything or after a reset.
 */
import type { ConsumptionEntityConfig, MeasuredApplianceConfig } from './consumptionTypes';

/**
 * No plug is assumed: entity ids differ on every installation, so the list
 * starts empty and the user adds the plugs that measure power in the editor.
 */
const DEFAULT_APPLIANCES: MeasuredApplianceConfig[] = [];

/**
 * The entity ids the e-bloc.ro integration creates. Unlike the appliance plugs
 * these are the same on every installation of that integration, so they are a
 * useful default rather than a guess.
 */
export const DEFAULT_CONSUMPTION_CONFIG: ConsumptionEntityConfig = {
  buildingAccountEntityId: 'sensor.date_client',
  buildingMeterIndexEntityId: 'sensor.index_contor',
  buildingPaymentsEntityId: 'sensor.plati_si_chitante',
  appliances: DEFAULT_APPLIANCES,
};
