// The entities of an appliance that its profile did not draw, in plain rows.
import { useI18n } from '../../../../i18n/I18nProvider';
import type { HaEntityStateMap } from '../../../../types/ha';
import { optionLabel } from '../../../detail/DetailParts';
import type { ApplianceEntity } from '../applianceModel';
import { EntityRow } from './EntityRow';
import type { RunService } from './runService';

const CONTROL_ORDER = ['switch', 'light', 'lock', 'select', 'number', 'button', 'siren', 'text', 'sensor', 'binary_sensor', 'event', 'update'];

function byDomain(left: ApplianceEntity, right: ApplianceEntity) {
  const order = (entity: ApplianceEntity) => {
    const index = CONTROL_ORDER.indexOf(entity.domain);
    return index < 0 ? CONTROL_ORDER.length : index;
  };
  return order(left) - order(right) || left.label.localeCompare(right.label);
}

/**
 * Everything a profile did not draw: the controls, then the settings, then the
 * diagnostics folded away. Entities hidden in Home Assistant stay hidden.
 */
export function RemainingEntities({
  entities,
  states,
  run,
  shown,
}: {
  entities: readonly ApplianceEntity[];
  states: HaEntityStateMap;
  run: RunService;
  shown: ReadonlySet<string>;
}) {
  const { t } = useI18n();
  const optionName = (option: string) => {
    const friendly = states[option]?.rawAttributes?.friendly_name;
    return typeof friendly === 'string' && friendly.trim() ? friendly.trim() : optionLabel(option, t);
  };
  const rest = entities.filter((entity) => !shown.has(entity.entityId) && !entity.hidden && !entity.pageHidden && states[entity.entityId]);
  const controls = rest.filter((entity) => entity.category === null).sort(byDomain);
  const settings = rest.filter((entity) => entity.category === 'config').sort(byDomain);
  const diagnostics = rest.filter((entity) => entity.category === 'diagnostic').sort(byDomain);
  const rows = (list: ApplianceEntity[]) => (
    <ul className="cx-eq-rows">
      {list.map((entity) => (
        <EntityRow key={entity.entityId} entity={entity} state={states[entity.entityId]} run={run} optionName={optionName} />
      ))}
    </ul>
  );
  return (
    <>
      {controls.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.appliance.more')}</h2>
          {rows(controls)}
        </section>
      ) : null}
      {settings.length > 0 ? (
        <section className="cx-eq-panel">
          <h2 className="cx-eq-panel__title">{t('equipment.appliance.settings')}</h2>
          {rows(settings)}
        </section>
      ) : null}
      {diagnostics.length > 0 ? (
        <details className="cx-eq-details">
          <summary>{t('equipment.appliance.diagnostics', { count: diagnostics.length })}</summary>
          <div>{rows(diagnostics)}</div>
        </details>
      ) : null}
    </>
  );
}
