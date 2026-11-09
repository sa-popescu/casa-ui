/**
 * Which identity facts of the building account the page lists under it (the
 * client code, the apartment, the people declared), each only when the
 * portal reported it.
 */
import type { BuildingAccountData } from '../../../services/consumptionTypes';
import type { NumberFormatter, Translate } from '../consumptionFormat';

export type BuildingIdentityFigure = { key: string; label: string; value: string };

export function listBuildingIdentityFigures(
  building: BuildingAccountData,
  t: Translate,
  formatNumber: NumberFormatter,
): BuildingIdentityFigure[] {
  const identityFigures: BuildingIdentityFigure[] = [];
  if (building.clientCode !== null) {
    identityFigures.push({
      key: 'clientCode',
      label: t('consumption.building.clientCode'),
      value: building.clientCode,
    });
  }
  if (building.apartment !== null) {
    identityFigures.push({
      key: 'apartment',
      label: t('consumption.building.apartment'),
      value: building.apartment,
    });
  }
  if (building.declaredPeople !== null) {
    identityFigures.push({
      key: 'declaredPeople',
      label: t('consumption.building.declaredPeople'),
      value: formatNumber(building.declaredPeople),
    });
  }
  return identityFigures;
}
