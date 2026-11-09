/**
 * The quiet line under the building account with its identity facts: client
 * code, apartment and the people declared. Nothing when the portal gave none.
 */
import { Users } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { BuildingAccountData } from '../../../services/consumptionTypes';
import { listBuildingIdentityFigures } from './buildingIdentityModel';

export function BuildingIdentityLine({ building }: { building: BuildingAccountData }) {
  const { t, formatNumber } = useI18n();
  const identityFigures = listBuildingIdentityFigures(building, t, formatNumber);

  return identityFigures.length > 0 ? (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1">
      <Users size={14} className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true" />
      {identityFigures.map((item) => (
        <span key={item.key} className="text-xs text-[color:var(--ui-text-tertiary)]">
          {`${item.label}: `}
          <span className="font-medium text-[color:var(--ui-text-secondary)]">{item.value}</span>
        </span>
      ))}
    </div>
  ) : null;
}
