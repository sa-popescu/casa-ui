import React from 'react';
import { motion } from 'framer-motion';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Battery, Home, MoonStar, SunMedium, TowerControl } from 'lucide-react';
import {
  deriveSolarMixPct,
  EMPTY_CONSUMPTION_DATA,
  type ConsumptionDashboardData,
} from '../../hooks/useConsumptionConfig';
import { ChartCard, ChartEmptyState, DetailScaffold, IntervalKey, IntervalPills, PremiumTooltip } from './shared';
import { NO_ORBITAL_DEVICES, OrbitalDevices } from './orbitalDevices';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';

type NumberFormatter = ReturnType<typeof useI18n>['formatNumber'];

type EnergyMode = 'GIORNO' | 'NOTTE';

const SOLAR_HOME_PATH = 'M 50 18 L 50 50';
const GRID_HOME_PATH = 'M 25 82 L 50 50';
const HOME_BATTERY_PATH = 'M 50 50 L 78 50';
const BATTERY_HOME_PATH = 'M 78 50 L 50 50';

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function formatKw(formatNumber: NumberFormatter, value: number) {
  return `${formatNumber(value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} kW`;
}

function NodeChip({
  label,
  value,
  icon,
  positionClassName,
  active,
  accentClassName,
  isCenter = false,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  positionClassName: string;
  active: boolean;
  accentClassName: string;
  isCenter?: boolean;
}) {
  return (
    <motion.div
      className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20 bg-white/10 p-2 backdrop-blur-xl ${positionClassName} ${
        isCenter ? 'h-24 w-24 sm:h-28 sm:w-28' : 'h-20 w-20 sm:h-24 sm:w-24'
      }`}
      animate={{
        boxShadow: active
          ? ['0 0 0 rgba(255,255,255,0)', '0 0 32px rgba(255,255,255,0.3)', '0 0 0 rgba(255,255,255,0)']
          : '0 0 0 rgba(255,255,255,0)',
        scale: isCenter && active ? [1, 1.03, 1] : 1,
      }}
      transition={{ duration: 2.3, repeat: Infinity, ease: 'easeInOut' }}
    >
      <div className={`absolute inset-0 rounded-full opacity-70 ${accentClassName}`} />
      <div className="relative flex h-full w-full flex-col items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] shadow-lg backdrop-blur-xl">
        <span className="text-white/85">{icon}</span>
        <p className="mt-1 text-[8px] uppercase tracking-[0.12em] text-white/60 sm:text-[9px]">{label}</p>
        <p className="text-[10px] font-semibold text-white sm:text-[11px]">{value}</p>
      </div>
    </motion.div>
  );
}

// "Dardi luminosi" stile laser per il sistema orbitale
function OrbitalLasers({
  pathId,
  color,
  amount,
}: {
  pathId: string;
  color: string;
  amount: number;
}) {
  const count = clamp(Math.round(amount * 1.5), 2, 8);
  const duration = clamp(3.2 - Math.min(amount, 7) * 0.28, 1.1, 3.2);

  return (
    <>
      {Array.from({ length: count }).map((_, index) => (
        <g key={`${pathId}-${index}`}>
          {/* Core dot */}
          <circle r="0.42" fill={color}>
            <animateMotion
              dur={`${duration}s`}
              begin={`${-(index * duration) / count}s`}
              repeatCount="indefinite"
              rotate="auto"
            >
              <mpath href={`#${pathId}`} />
            </animateMotion>
          </circle>
          {/* Soft glow */}
          <circle r="0.92" fill={color} fillOpacity="0.22">
            <animateMotion
              dur={`${duration}s`}
              begin={`${-(index * duration) / count}s`}
              repeatCount="indefinite"
              rotate="auto"
            >
              <mpath href={`#${pathId}`} />
            </animateMotion>
          </circle>
        </g>
      ))}
    </>
  );
}

export function EnergiaDetail({
  title,
  interval,
  onIntervalChange,
  onBack,
  dashboardData,
}: {
  title: string;
  interval: IntervalKey;
  onIntervalChange: (value: IntervalKey) => void;
  onBack: () => void;
  dashboardData?: ConsumptionDashboardData;
}) {
  const { t, formatNumber } = useI18n();
  const liveData = dashboardData ?? EMPTY_CONSUMPTION_DATA;

  // A node appears only when its sensor reports a value. A configured entity
  // that Home Assistant does not know about counts as absent, not as zero.
  const visibleNodes = React.useMemo(
    () => ({
      solar: liveData.solarPowerKw !== null,
      grid: liveData.gridPowerKw !== null,
      home: liveData.homePowerKw !== null,
      battery: liveData.batterySocPct !== null || liveData.batteryPowerKw !== null,
    }),
    [liveData.batteryPowerKw, liveData.batterySocPct, liveData.gridPowerKw, liveData.homePowerKw, liveData.solarPowerKw],
  );

  const solarKw = liveData.solarPowerKw === null ? null : Math.max(0, liveData.solarPowerKw);
  const gridKw = liveData.gridPowerKw === null ? null : Math.max(0, Math.abs(liveData.gridPowerKw));
  const homeKw = liveData.homePowerKw === null ? null : Math.max(0, liveData.homePowerKw);
  const batteryPowerKw = liveData.batteryPowerKw;
  const batteryAbsKw = batteryPowerKw === null ? 0 : Math.max(0, Math.abs(batteryPowerKw));
  const batterySocPct = liveData.batterySocPct;

  const canDayFlow = visibleNodes.solar && visibleNodes.home;
  const canNightFlow = visibleNodes.grid && visibleNodes.home;
  const canBatteryFlow = liveData.batteryPowerKw !== null && visibleNodes.home;
  const batteryCharging = canBatteryFlow && batteryPowerKw !== null && batteryPowerKw > 0.05;
  const batteryDischarging = canBatteryFlow && batteryPowerKw !== null && batteryPowerKw < -0.05;
  const hasAnyConfiguredFlow = canDayFlow || canNightFlow || canBatteryFlow;

  const [mode, setMode] = React.useState<EnergyMode>(canDayFlow ? 'GIORNO' : 'NOTTE');

  React.useEffect(() => {
    if (mode === 'GIORNO' && !canDayFlow && canNightFlow) {
      setMode('NOTTE');
      return;
    }
    if (mode === 'NOTTE' && !canNightFlow && canDayFlow) {
      setMode('GIORNO');
    }
  }, [canDayFlow, canNightFlow, mode]);

  // Flow amounts only drive the animation speed of the laser dots; the floor
  // keeps a slow trickle visible and is never shown as a reading.
  const dayFlowKw = canDayFlow ? Math.max(0.8, Math.min(solarKw ?? 0, homeKw ?? 0)) : 0;
  const nightFlowKw = canNightFlow ? Math.max(0.8, gridKw ?? homeKw ?? 0) : 0;
  // No Home Assistant energy devices are wired to the orbital ring yet.
  const energyDevices = NO_ORBITAL_DEVICES;

  const solarMixPct = React.useMemo(() => deriveSolarMixPct(liveData), [liveData]);

  const pieData = React.useMemo(() => {
    if (solarMixPct === null) {
      return [];
    }
    const gridMix = clamp(100 - solarMixPct, 0, 100);
    return [
      { name: t('consumption.source.solar'), value: solarMixPct, color: '#34d399' },
      { name: t('consumption.source.grid'), value: gridMix, color: '#60a5fa' },
    ];
  }, [solarMixPct, t]);

  /** Storage and vehicle readings, listed only where a sensor reports one. */
  const storageMetrics = React.useMemo(() => {
    const entries: Array<{ labelKey: TranslationKey; value: string }> = [];
    if (batterySocPct !== null) {
      entries.push({ labelKey: 'consumption.node.battery', value: `${formatNumber(batterySocPct)}%` });
    }
    if (batteryPowerKw !== null) {
      entries.push({ labelKey: 'consumption.energy.batteryPower', value: formatKw(formatNumber, batteryPowerKw) });
    }
    if (liveData.evSocPct !== null) {
      entries.push({ labelKey: 'consumption.node.ev', value: `${formatNumber(liveData.evSocPct)}%` });
    }
    if (liveData.evPowerKw !== null) {
      entries.push({ labelKey: 'consumption.energy.evPower', value: formatKw(formatNumber, liveData.evPowerKw) });
    }
    return entries;
  }, [batteryPowerKw, batterySocPct, formatNumber, liveData.evPowerKw, liveData.evSocPct]);

  const left = (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[1.5rem] bg-[#07131f] bg-[radial-gradient(circle_at_50%_42%,rgba(56,189,248,0.16)_0%,#07131f_72%)]">
      <div className="absolute inset-0 bg-[linear-gradient(145deg,rgba(255,255,255,0.05)_0%,rgba(255,255,255,0.01)_40%,rgba(15,23,42,0.3)_100%)]" />

      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-1 pb-14 pt-1 sm:px-3 sm:pb-[4.5rem] sm:pt-2">
        <div className="relative aspect-square h-full max-h-[min(100%,38rem)] w-full max-w-[38rem]">
          {/* ANELLI ORBITALI DI SFONDO */}
          <div className="absolute left-[50%] top-[50%] h-[60%] w-[60%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/5 bg-transparent" />
          <div className="absolute left-[50%] top-[50%] h-[90%] w-[90%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.02] bg-transparent" />

          <OrbitalDevices
            devices={energyDevices}
            centerX={50}
            centerY={50}
            radius={36}
            angleOffsetDeg={60}
            zClassName="z-30"
          />

          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
        <defs>
          <filter id="laserGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {canDayFlow ? (
          <path id="orbit-solar-home" d={SOLAR_HOME_PATH} stroke="rgba(255,255,255,0.06)" strokeWidth="2" fill="none" strokeLinecap="round" />
        ) : null}
        {canNightFlow ? (
          <path id="orbit-grid-home" d={GRID_HOME_PATH} stroke="rgba(255,255,255,0.06)" strokeWidth="2" fill="none" strokeLinecap="round" />
        ) : null}
        {canBatteryFlow ? (
          <>
            <path id="orbit-home-battery-base" d={HOME_BATTERY_PATH} stroke="rgba(255,255,255,0.06)" strokeWidth="2" fill="none" strokeLinecap="round" />
            <path id="orbit-battery-home" d={BATTERY_HOME_PATH} stroke="transparent" strokeWidth="2" fill="none" strokeLinecap="round" />
          </>
        ) : null}

        {/* LINEE LUMINOSE ATTIVE */}
        {canDayFlow ? (
          <motion.path
            d={SOLAR_HOME_PATH}
            stroke="rgba(250,204,21,0.8)"
            strokeWidth="2.4"
            fill="none"
            strokeLinecap="round"
            filter="url(#laserGlow)"
            animate={{ opacity: mode === 'GIORNO' ? [0.4, 0.9, 0.4] : 0.1 }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        ) : null}

        {canNightFlow ? (
          <motion.path
            d={GRID_HOME_PATH}
            stroke="rgba(96,165,250,0.8)"
            strokeWidth="2.4"
            fill="none"
            strokeLinecap="round"
            filter="url(#laserGlow)"
            animate={{ opacity: mode === 'NOTTE' ? [0.4, 0.9, 0.4] : 0.1 }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        ) : null}
        {batteryCharging ? (
          <motion.path
            d={HOME_BATTERY_PATH}
            stroke="rgba(34,197,94,0.84)"
            strokeWidth="2.4"
            fill="none"
            strokeLinecap="round"
            filter="url(#laserGlow)"
            animate={{ opacity: [0.4, 0.9, 0.4] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        ) : null}
        {batteryDischarging ? (
          <motion.path
            d={BATTERY_HOME_PATH}
            stroke="rgba(16,185,129,0.86)"
            strokeWidth="2.4"
            fill="none"
            strokeLinecap="round"
            filter="url(#laserGlow)"
            animate={{ opacity: [0.4, 0.9, 0.4] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
        ) : null}

        {/* DARDI LASER */}
        {mode === 'GIORNO' && canDayFlow ? (
          <OrbitalLasers pathId="orbit-solar-home" color="rgba(250,204,21,1)" amount={dayFlowKw} />
        ) : null}
        {mode === 'NOTTE' && canNightFlow ? (
          <OrbitalLasers pathId="orbit-grid-home" color="rgba(96,165,250,1)" amount={nightFlowKw} />
        ) : null}
        {batteryCharging ? (
          <OrbitalLasers pathId="orbit-home-battery-base" color="rgba(34,197,94,1)" amount={Math.max(0.8, batteryAbsKw)} />
        ) : null}
        {batteryDischarging ? (
          <OrbitalLasers pathId="orbit-battery-home" color="rgba(16,185,129,1)" amount={Math.max(0.8, batteryAbsKw)} />
        ) : null}
      </svg>

      {/* NODI POSIZIONATI IN MODO ORBITALE CENTRICO */}
      {solarKw !== null ? (
        <NodeChip
          label={t('consumption.source.solar')}
          value={formatKw(formatNumber, solarKw)}
          icon={<SunMedium size={18} />}
          positionClassName="left-[50%] top-[18%]"
          active={mode === 'GIORNO' && canDayFlow}
          accentClassName="bg-[radial-gradient(circle,rgba(250,204,21,0.4)_0%,transparent_72%)]"
        />
      ) : null}

      {gridKw !== null ? (
        <NodeChip
          label={t('consumption.source.grid')}
          value={formatKw(formatNumber, gridKw)}
          icon={<TowerControl size={18} />}
          positionClassName="left-[25%] top-[82%]"
          active={mode === 'NOTTE' && canNightFlow}
          accentClassName="bg-[radial-gradient(circle,rgba(96,165,250,0.42)_0%,transparent_72%)]"
        />
      ) : null}

      {homeKw !== null ? (
        <NodeChip
          label={t('consumption.node.home')}
          value={formatKw(formatNumber, homeKw)}
          icon={<Home size={22} />}
          positionClassName="left-[50%] top-[50%]"
          active={(mode === 'GIORNO' && canDayFlow) || (mode === 'NOTTE' && canNightFlow)}
          accentClassName="bg-[radial-gradient(circle,rgba(255,255,255,0.4)_0%,transparent_72%)]"
          isCenter={true}
        />
      ) : null}
      {batterySocPct !== null ? (
        <NodeChip
          label={t('consumption.node.battery')}
          value={`${formatNumber(batterySocPct)}%`}
          icon={<Battery size={18} />}
          positionClassName="left-[78%] top-[50%]"
          active={batteryCharging || batteryDischarging}
          accentClassName="bg-[radial-gradient(circle,rgba(34,197,94,0.35)_0%,transparent_72%)]"
        />
      ) : null}
        </div>

        <div className="absolute bottom-3 left-1/2 z-40 -translate-x-1/2">
          <div className="flex rounded-full border border-white/[0.06] bg-white/[0.02] p-0.5">
            <button
              type="button"
              onClick={() => setMode('GIORNO')}
              disabled={!canDayFlow}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-all ${
                mode === 'GIORNO'
                  ? 'bg-white/10 font-medium text-white shadow-sm backdrop-blur-md'
                  : 'text-white/40 hover:text-white/70'
              } ${!canDayFlow ? 'cursor-not-allowed opacity-35' : ''}`}
            >
              <SunMedium size={13} />
              {t('consumption.energy.mode.day')}
            </button>
            <button
              type="button"
              onClick={() => setMode('NOTTE')}
              disabled={!canNightFlow}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-all ${
                mode === 'NOTTE'
                  ? 'bg-white/10 font-medium text-white shadow-sm backdrop-blur-md'
                  : 'text-white/40 hover:text-white/70'
              } ${!canNightFlow ? 'cursor-not-allowed opacity-35' : ''}`}
            >
              <MoonStar size={13} />
              {t('consumption.energy.mode.night')}
            </button>
          </div>
        </div>
      </div>

      {!hasAnyConfiguredFlow ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center px-6">
          <div className="liquid-glass-card px-5 py-4 text-center">
            <p className="text-sm font-medium text-[color:var(--ui-text-primary)]">{t('consumption.energy.setupHint')}</p>
          </div>
        </div>
      ) : null}

      {storageMetrics.length > 0 ? (
        <div className="relative z-10 flex gap-1 border-t border-white/[0.04] bg-white/[0.01] px-2 py-2.5 sm:justify-around sm:gap-2 sm:p-3">
          {storageMetrics.map((metric) => (
            <div key={metric.labelKey} className="min-w-0 flex-1 px-1 text-center">
              <p className="truncate text-[0.66rem] font-medium leading-tight text-white/50 sm:text-xs">{t(metric.labelKey)}</p>
              <p className="mt-1 truncate text-[0.78rem] font-semibold leading-tight text-white sm:text-sm">{metric.value}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );

  const right = (
    <>
      <ChartCard
        title={t('consumption.energy.chart.productionVsConsumption')}
        controls={<IntervalPills value={interval} onChange={onIntervalChange} />}
      >
        <ChartEmptyState />
      </ChartCard>

      <ChartCard title={t('consumption.energy.chart.mix')}>
        {pieData.length === 0 ? (
          <ChartEmptyState messageKey="consumption.chart.noReadings" />
        ) : (
        <div className="flex h-full flex-col items-center justify-center">
          <div className="relative h-40 min-h-40 w-full min-w-0 sm:h-44">
            <ResponsiveContainer
              width="100%"
              height="100%"
              minWidth={0}
              minHeight={160}
              initialDimension={{ width: 320, height: 160 }}
            >
              <PieChart>
                <Tooltip content={<PremiumTooltip suffix="%" />} />
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="75%"
                  outerRadius="90%"
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={2}
                  stroke="rgba(255,255,255,0.05)"
                >
                  {pieData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>

            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="text-center">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[color:var(--ui-text-tertiary)]">{t('consumption.energy.mixShort')}</p>
                <p className="text-xl font-bold tracking-tight text-[color:var(--ui-text-primary)]">
                  {`${formatNumber(pieData[0].value, { maximumFractionDigits: 0 })}%`}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-[color:var(--ui-text-secondary)]">
            {pieData.map((entry) => (
              <div key={`legend-${entry.name}`} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                <span>
                  {entry.name} {formatNumber(entry.value, { maximumFractionDigits: 0 })}%
                </span>
              </div>
            ))}
          </div>
        </div>
        )}
      </ChartCard>
    </>
  );

  return <DetailScaffold title={title} onBack={onBack} left={left} right={right} />;
}

export default EnergiaDetail;
