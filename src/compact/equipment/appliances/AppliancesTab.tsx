import { useId, useState } from 'react';
import { AirVent, Cat, Cpu, Droplets, Fan, PawPrint, Plug, Refrigerator, Sparkles, Tv, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import type { HaEntityStateMap } from '../../../types/ha';
import type { RunService } from './applianceControls';
import { findEntity, type Appliance, type ApplianceKind } from './applianceModel';
import { useApplianceStatus } from './applianceStatus';

export const APPLIANCE_ICONS: Record<ApplianceKind, LucideIcon> = {
  climate: AirVent,
  tv: Tv,
  litter: Cat,
  humidifier: Droplets,
  fan: Fan,
  feeder: PawPrint,
  fridge: Refrigerator,
  plug: Plug,
  vacuum: Sparkles,
  other: Cpu,
};

type Filter = 'all' | 'on' | 'attention';

type AppliancesTabProps = {
  appliances: readonly Appliance[];
  hiddenAppliances: readonly Appliance[];
  areas: readonly HaArea[];
  states: HaEntityStateMap;
  run: RunService;
  isAdmin: boolean;
  onOpen: (applianceId: string) => void;
  onShow: (applianceId: string) => void;
};

/**
 * Dispozitive › Aparate: the appliances by room, each with what it is doing
 * now and, for the two that are used in passing (the feeder, the litter box),
 * the one action that matters. Filters for what runs and what needs someone.
 */
export function AppliancesTab({ appliances, hiddenAppliances, areas, states, run, isAdmin, onOpen, onShow }: AppliancesTabProps) {
  const { t } = useI18n();
  const status = useApplianceStatus();
  const [filter, setFilter] = useState<Filter>('all');
  const hiddenTitleId = useId();
  const described = appliances.map((appliance) => ({ appliance, status: status(appliance, states) }));
  const activeCount = described.filter((entry) => entry.status.active).length;
  const attentionCount = described.filter((entry) => entry.status.attention).length;
  const shown = described.filter((entry) =>
    filter === 'on' ? entry.status.active : filter === 'attention' ? Boolean(entry.status.attention) : true,
  );

  // By room, in the order Home Assistant keeps them; those without one last.
  const areaOrder = new Map(areas.map((area, index) => [area.area_id, index] as const));
  const groups = new Map<string, typeof shown>();
  shown.forEach((entry) => {
    const key = entry.appliance.areaId && areaOrder.has(entry.appliance.areaId) ? entry.appliance.areaId : '';
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  });
  const orderedGroups = [...groups.entries()].sort(
    ([left], [right]) => (areaOrder.get(left) ?? Number.MAX_SAFE_INTEGER) - (areaOrder.get(right) ?? Number.MAX_SAFE_INTEGER),
  );
  const areaName = (areaId: string) => areas.find((area) => area.area_id === areaId)?.name ?? t('equipment.appliances.noRoom');

  if (appliances.length === 0 && hiddenAppliances.length === 0) {
    return <p className="cx-eq-muted">{t('equipment.appliances.empty')}</p>;
  }

  return (
    <>
      <div className="cx-eq-chips" role="group" aria-label={t('equipment.appliances.filter')}>
        <button type="button" className="cx-eq-chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          {t('equipment.appliances.all')}
        </button>
        <button type="button" className="cx-eq-chip" aria-pressed={filter === 'on'} onClick={() => setFilter('on')}>
          {t('equipment.appliances.on', { count: activeCount })}
        </button>
        <button type="button" className="cx-eq-chip" aria-pressed={filter === 'attention'} onClick={() => setFilter('attention')}>
          {t('equipment.appliances.attention', { count: attentionCount })}
        </button>
      </div>

      {shown.length === 0 ? <p className="cx-eq-muted">{t('equipment.appliances.noneFiltered')}</p> : null}

      {orderedGroups.map(([areaId, entries]) => (
        <section key={areaId || 'none'} className="cx-eq-section">
          <h2 className="cx-eq-section__title">{areaName(areaId)}</h2>
          <div className="cx-eq-tiles">
            {entries.map(({ appliance, status: line }) => (
              <ApplianceTile
                key={appliance.id}
                appliance={appliance}
                line={line.line}
                value={line.value}
                active={line.active}
                attention={Boolean(line.attention)}
                states={states}
                run={run}
                onOpen={() => onOpen(appliance.id)}
              />
            ))}
          </div>
        </section>
      ))}

      {isAdmin && hiddenAppliances.length > 0 ? (
        <section className="cx-eq-section" aria-labelledby={hiddenTitleId}>
          <div className="cx-eq-section__head">
            <h2 id={hiddenTitleId} className="cx-eq-section__title">{t('equipment.appliances.hidden', { count: hiddenAppliances.length })}</h2>
            <span className="cx-eq-section__hint">{t('equipment.appliances.hiddenHint')}</span>
          </div>
          <ul className="cx-eq-list">
            {hiddenAppliances.map((appliance) => (
              <li key={appliance.id}>
                <span className="cx-eq-list__text">{appliance.name}</span>
                <button type="button" className="ui-button" onClick={() => onShow(appliance.id)}>
                  {t('equipment.appliances.show')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function ApplianceTile({
  appliance,
  line,
  value,
  active,
  attention,
  states,
  run,
  onOpen,
}: {
  appliance: Appliance;
  line: string;
  value: string | null;
  active: boolean;
  attention: boolean;
  states: HaEntityStateMap;
  run: RunService;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const Icon = APPLIANCE_ICONS[appliance.kind];
  // The one action worth a tap from the list.
  const quick =
    appliance.kind === 'feeder' && appliance.primaryEntityId
      ? { label: t('equipment.feeder.feedShort'), run: () => void run('number', 'set_value', { entity_id: appliance.primaryEntityId, value: 1 }) }
      : appliance.kind === 'litter'
        ? (() => {
            const clean = findEntity(appliance, 'button', /^clean$|(^|_)clean$/i);
            return clean ? { label: t('equipment.litter.cleanShort'), run: () => void run('button', 'press', { entity_id: clean.entityId }) } : null;
          })()
        : null;
  const quickUnavailable = (() => {
    if (!quick) return true;
    const target = appliance.kind === 'feeder' ? appliance.primaryEntityId : findEntity(appliance, 'button', /^clean$|(^|_)clean$/i)?.entityId;
    return !target || !states[target] || states[target]?.state === 'unavailable';
  })();
  const tile = (
    <button
      type="button"
      className="cx-eq-tile"
      data-active={active ? '' : undefined}
      data-attention={attention ? '' : undefined}
      onClick={onOpen}
      data-testid="appliance-tile"
    >
      <span className="cx-eq-tile__icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="cx-eq-tile__text">
        <span className="cx-eq-tile__name">{appliance.name}</span>
        <span className="cx-eq-tile__status">{line}</span>
      </span>
      {value ? <span className="cx-eq-tile__value">{value}</span> : null}
    </button>
  );
  if (!quick) return tile;
  return (
    <div className="cx-eq-tile__wrap">
      {tile}
      <button type="button" className="cx-eq-quick" disabled={quickUnavailable} onClick={quick.run}>
        {quick.label}
      </button>
    </div>
  );
}
