import { useState, type ReactNode } from 'react';
import { ChevronLeft, EyeOff, Power } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import type { HaEntityStateMap } from '../../../types/ha';
import { ConfirmBar, RemainingEntities, isOff, type RunService } from './applianceControls';
import type { Appliance } from './applianceModel';
import {
  ClimatePanel,
  FanPanel,
  FeederPanel,
  FridgePanel,
  HumidifierPanel,
  PlugPanel,
  climateEntityIds,
  fanEntityIds,
  feederEntityIds,
  fridgeEntityIds,
  humidifierEntityIds,
  plugEntityIds,
} from './AppliancePanels';
import { useApplianceStatus } from './applianceStatus';
import { LitterPanel, litterEntityIds } from './LitterPanel';
import { TvPanel, tvEntityIds } from './TvPanel';

type AppliancePageProps = {
  appliance: Appliance;
  areaName: string | null;
  states: HaEntityStateMap;
  run: RunService;
  callApi?: DashboardHaApiCaller;
  isAdmin: boolean;
  hidden: boolean;
  onBack: () => void;
  onSetHidden: (hidden: boolean) => void;
  onOpenChannels?: () => void;
};

// The domain whose turn_on and turn_off switch the appliance as a whole.
const POWER_DOMAINS = new Set(['climate', 'humidifier', 'fan', 'media_player', 'switch', 'vacuum']);

function shownBy(appliance: Appliance): Set<string> {
  switch (appliance.kind) {
    case 'climate':
      return climateEntityIds(appliance);
    case 'humidifier':
      return humidifierEntityIds(appliance);
    case 'fan':
      return fanEntityIds(appliance);
    case 'tv':
      return tvEntityIds(appliance);
    case 'litter':
      return litterEntityIds(appliance);
    case 'feeder':
      return feederEntityIds(appliance);
    case 'fridge':
      return fridgeEntityIds(appliance);
    case 'plug':
      return plugEntityIds(appliance);
    default:
      return new Set();
  }
}

/**
 * Dispozitive › Aparate › one appliance: its header (where it is, what it
 * says, on and off), the part drawn for its kind, then every other control,
 * setting and reading Home Assistant has for it.
 */
export function AppliancePage({ appliance, areaName, states, run, callApi, isAdmin, hidden, onBack, onSetHidden, onOpenChannels }: AppliancePageProps) {
  const { t } = useI18n();
  const status = useApplianceStatus()(appliance, states);
  const [confirmHide, setConfirmHide] = useState(false);
  const primary = appliance.primaryEntityId;
  const primaryDomain = primary?.split('.', 1)[0] ?? '';
  const primaryState = primary ? states[primary] : undefined;
  const canPower = Boolean(primary) && POWER_DOMAINS.has(primaryDomain) && appliance.kind !== 'feeder' && appliance.kind !== 'fridge';
  const on = !isOff(primaryState?.state);
  const panelProps = { appliance, states, run };
  const sub = [areaName, [appliance.manufacturer, appliance.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  let panel: ReactNode = null;
  switch (appliance.kind) {
    case 'climate':
      panel = <ClimatePanel {...panelProps} />;
      break;
    case 'humidifier':
      panel = <HumidifierPanel {...panelProps} />;
      break;
    case 'fan':
      panel = <FanPanel {...panelProps} />;
      break;
    case 'tv':
      panel = <TvPanel {...panelProps} onOpenChannels={onOpenChannels} />;
      break;
    case 'litter':
      panel = <LitterPanel {...panelProps} callApi={callApi} />;
      break;
    case 'feeder':
      panel = <FeederPanel {...panelProps} />;
      break;
    case 'fridge':
      panel = <FridgePanel {...panelProps} />;
      break;
    case 'plug':
      panel = <PlugPanel {...panelProps} />;
      break;
    default:
      panel = null;
  }
  // The kinds drawn in two columns of their own (the TV, the litter box)
  // take the page's width; the others sit in the left column.
  const wide = appliance.kind === 'tv' || appliance.kind === 'litter';

  return (
    <div className="cx-page cx-equipment cx-eq-detail" data-testid="appliance-page">
      <header className="cx-eq-detail__header">
        <button type="button" className="cx-eq-back" onClick={onBack}>
          <ChevronLeft size={18} aria-hidden="true" />
          {t('equipment.tab.appliances')}
        </button>
        <div className="cx-eq-detail__titles">
          <h1 className="cx-eq-detail__title">{appliance.name}</h1>
          {sub ? <span className="cx-eq-muted">{sub}</span> : null}
        </div>
        {canPower && primary ? (
          <button
            type="button"
            className="cx-power-button"
            data-on={on ? '' : undefined}
            disabled={!primaryState || primaryState.state === 'unavailable'}
            onClick={() => void run(primaryDomain, on ? 'turn_off' : 'turn_on', { entity_id: primary })}
          >
            <Power size={18} aria-hidden="true" />
            {t(on ? 'equipment.power.off' : 'equipment.power.on')}
          </button>
        ) : null}
      </header>

      {status.attention ? (
        <p className="cx-eq-warning" role="status">{status.attention}</p>
      ) : status.line ? (
        <p className="cx-eq-muted">{status.line}</p>
      ) : null}

      {wide ? (
        <>
          {panel}
          <div className="cx-eq-columns">
            <div className="cx-eq-column">
              <RemainingEntities entities={appliance.entities} states={states} run={run} shown={shownBy(appliance)} />
            </div>
          </div>
        </>
      ) : (
        <div className="cx-eq-columns">
          <div className="cx-eq-column">{panel}</div>
          <div className="cx-eq-column">
            <RemainingEntities entities={appliance.entities} states={states} run={run} shown={shownBy(appliance)} />
          </div>
        </div>
      )}

      {isAdmin ? (
        confirmHide ? (
          <ConfirmBar
            text={t('equipment.appliance.hideConfirm', { name: appliance.name })}
            confirmLabel={t('equipment.appliance.hide')}
            onConfirm={() => {
              setConfirmHide(false);
              onSetHidden(true);
            }}
            onCancel={() => setConfirmHide(false)}
          />
        ) : (
          <button type="button" className="ui-button cx-eq-start" onClick={() => (hidden ? onSetHidden(false) : setConfirmHide(true))}>
            <EyeOff size={15} aria-hidden="true" />
            {t(hidden ? 'equipment.appliances.show' : 'equipment.appliance.hide')}
          </button>
        )
      ) : null}
    </div>
  );
}
