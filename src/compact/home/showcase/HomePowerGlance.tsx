import { useEffect, useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import { useEnergyEntityNames, usePowerNow } from '../../../hooks/useEnergyInsights';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';
import { fetchEnergySetup, type EnergySetup } from '../../../services/energyStatisticsClient';
import { resolveEnergySources, type EnergyCardInput, type EnergySources } from '../../../services/energyInsightsModel';
import { GlanceButton } from './HomeGlance';

// The same sensors as the Consumption page's "right now": the grid meters of
// the Energy dashboard, otherwise the measured devices that count in the total.
function powerEntityIds(sources: EnergySources | null) {
  if (!sources) return [];
  if (sources.housePowerEntityIds.length > 0) return sources.housePowerEntityIds;
  return sources.devices
    .filter((device) => device.countsInTotal && device.powerEntityId)
    .map((device) => device.powerEntityId as string);
}

/**
 * The power the house draws right now, from the Energy dashboard's settings
 * (read once and shared with the Consumption page, see fetchEnergySetup) and
 * the live power sensors. Only this card redraws when a reading moves.
 */
export function useHousePower({
  connected,
  callApi,
  cards,
}: {
  connected: boolean;
  callApi: DashboardHaApiCaller | null | undefined;
  cards: readonly EnergyCardInput[];
}) {
  const entityNames = useEnergyEntityNames();
  const [setup, setSetup] = useState<EnergySetup | null>(null);
  useEffect(() => {
    if (!connected || !callApi) return undefined;
    let cancelled = false;
    void fetchEnergySetup(callApi).then((result) => {
      if (!cancelled) setSetup(result);
    });
    return () => {
      cancelled = true;
    };
  }, [callApi, connected]);
  const sources = useMemo(
    () =>
      setup?.status === 'ready'
        ? resolveEnergySources({ prefs: setup.prefs, costSensors: setup.costSensors, cards, metadata: setup.metadata, entityNames })
        : null,
    [cards, entityNames, setup],
  );
  const ids = useMemo(() => powerEntityIds(sources), [sources]);
  const power = usePowerNow(ids);
  return { power, fromGrid: (sources?.housePowerEntityIds.length ?? 0) > 0 };
}

export function HomePowerGlance({
  connected,
  callApi,
  cards,
  onOpen,
}: {
  connected: boolean;
  callApi: DashboardHaApiCaller | null | undefined;
  cards: readonly EnergyCardInput[];
  onOpen: () => void;
}) {
  const { t, formatNumber } = useI18n();
  const { power, fromGrid } = useHousePower({ connected, callApi, cards });
  if (!power) return null;
  const value = Math.abs(power.watts) >= 1000
    ? `${formatNumber(power.watts / 1000, { maximumFractionDigits: 2 })} kW`
    : `${formatNumber(Math.round(power.watts))} W`;
  return (
    <GlanceButton
      icon={Zap}
      title={t('homeGlance.power.title')}
      value={value}
      detail={fromGrid ? t('homeGlance.power.grid') : t('homeGlance.power.devices', { count: power.sensors })}
      label={t('homeGlance.power.open', { value })}
      onClick={onOpen}
    />
  );
}
