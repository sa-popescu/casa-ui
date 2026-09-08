import React from 'react';
import { motion } from 'framer-motion';
import { CloudRain, Droplets, Home, Waves } from 'lucide-react';
import { EMPTY_CONSUMPTION_DATA, type ConsumptionDashboardData } from '../../hooks/useConsumptionConfig';
import { ChartCard, ChartEmptyState, DetailScaffold, IntervalKey } from './shared';
import { NO_ORBITAL_DEVICES, OrbitalDevices } from './orbitalDevices';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';

const RAIN_DROP_OFFSETS = [8, 16, 25, 33, 42, 51, 59, 67, 76, 84];

/** Shown wherever a reading is missing, so an empty slot stays visibly empty. */
const EMPTY_VALUE = '—';

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function WaterNode({
  label,
  value,
  icon,
  positionClassName,
  accentClassName,
  active,
  large = false,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  positionClassName: string;
  accentClassName: string;
  active: boolean;
  large?: boolean;
}) {
  return (
    <motion.div
      className={`absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20 bg-white/10 p-2 backdrop-blur-xl ${
        large ? 'h-24 w-24' : 'h-20 w-20'
      } ${positionClassName}`}
      animate={{
        boxShadow: active
          ? ['0 0 0 rgba(34,211,238,0)', '0 0 30px rgba(34,211,238,0.32)', '0 0 0 rgba(34,211,238,0)']
          : '0 0 0 rgba(34,211,238,0)',
        scale: active ? [1, 1.03, 1] : 1,
      }}
      transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
    >
      <div className={`absolute inset-0 rounded-full opacity-80 ${accentClassName}`} />
      <div className="relative flex h-full w-full flex-col items-center justify-center rounded-full border border-white/10 bg-black/35">
        <span className="text-white/90">{icon}</span>
        <p className="mt-1 text-[8.5px] uppercase tracking-[0.12em] text-white/60">{label}</p>
        <p className="text-[10.5px] font-semibold text-white">{value}</p>
      </div>
    </motion.div>
  );
}

function WaterFlowParticles({
  pathId,
  color,
  amount,
}: {
  pathId: string;
  color: string;
  amount: number;
}) {
  const count = clamp(Math.round(amount * 1.2), 2, 9);
  const duration = clamp(3.4 - Math.min(amount, 10) * 0.24, 1.25, 3.4);

  return (
    <>
      {Array.from({ length: count }).map((_, index) => (
        <g key={`${pathId}-${index}`}>
          <circle r="0.4" fill={color}>
            <animateMotion
              dur={`${duration}s`}
              begin={`${-(index * duration) / count}s`}
              repeatCount="indefinite"
              rotate="auto"
            >
              <mpath href={`#${pathId}`} />
            </animateMotion>
          </circle>
          <circle r="0.95" fill={color} fillOpacity="0.2">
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

export function AcquaDetail({
  title,
  interval: _interval,
  onIntervalChange: _onIntervalChange,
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

  // No Home Assistant water devices are wired to the orbital ring yet.
  const waterDevices = NO_ORBITAL_DEVICES;

  const currentLiters = liveData.waterCurrentLiters;
  const goalLiters = liveData.waterGoalLiters;
  const rainFlow = liveData.waterRainRecoveryLitersPerMin;
  const isRaining = rainFlow !== null && rainFlow > 0;

  /**
   * How full the tank illustration is drawn. It is the measured volume against
   * the configured daily goal, nothing else; without both readings the tank is
   * drawn empty rather than part-filled.
   */
  const fillPct =
    currentLiters === null || goalLiters === null || goalLiters <= 0
      ? 0
      : clamp(Math.round((currentLiters / goalLiters) * 100), 0, 100);

  /** Every water reading that a sensor actually reports, in display order. */
  const readings = React.useMemo(() => {
    const entries: Array<{ labelKey: TranslationKey; value: string }> = [];
    if (currentLiters !== null) {
      entries.push({
        labelKey: 'consumption.card.water.total',
        value: `${formatNumber(Math.round(currentLiters))} L`,
      });
    }
    if (goalLiters !== null) {
      entries.push({
        labelKey: 'consumption.card.water.goal',
        value: `${formatNumber(Math.round(goalLiters))} L`,
      });
    }
    if (rainFlow !== null) {
      entries.push({
        labelKey: 'consumption.water.source.rain',
        value: `${formatNumber(rainFlow, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L/m`,
      });
    }
    return entries;
  }, [currentLiters, formatNumber, goalLiters, rainFlow]);

  const left = (
    <div className="relative h-full w-full overflow-hidden rounded-[1.5rem] bg-[#07131f] bg-[radial-gradient(circle_at_50%_48%,rgba(34,211,238,0.28)_0%,rgba(34,211,238,0.08)_42%,#07131f_78%)]">
      <div className="absolute inset-0 bg-[linear-gradient(145deg,rgba(255,255,255,0.08)_0%,rgba(255,255,255,0.03)_38%,rgba(15,23,42,0.24)_100%)]" />

      <motion.div
        className="absolute -inset-[25%] bg-[radial-gradient(circle,rgba(56,189,248,0.2)_0%,transparent_60%)]"
        animate={{ rotate: [0, 360], opacity: [0.32, 0.15, 0.32] }}
        transition={{ duration: 30, repeat: Infinity, ease: 'linear' }}
      />

      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative h-full max-h-full max-w-full aspect-square">
          <OrbitalDevices
            devices={waterDevices}
            centerX={50}
            centerY={35}
            radius={18}
            angleOffsetDeg={90}
            zClassName="z-20"
          />

          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
            <defs>
              <filter id="waterGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="1.4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <path id="water-grid-tank" d="M 18 62 L 34 62 L 44 64" stroke="rgba(255,255,255,0.08)" strokeWidth="2" fill="none" strokeLinecap="round" />
            {rainFlow !== null ? (
              <path id="water-rain-tank" d="M 78 22 L 78 42 L 59 62 L 54 64" stroke="rgba(255,255,255,0.08)" strokeWidth="2" fill="none" strokeLinecap="round" />
            ) : null}
            <path id="water-tank-home" d="M 50 64 L 50 35" stroke="rgba(255,255,255,0.08)" strokeWidth="2" fill="none" strokeLinecap="round" />

            {rainFlow !== null ? (
              <motion.path
                d="M 78 22 L 78 42 L 59 62 L 54 64"
                stroke="rgba(34,211,238,0.92)"
                strokeWidth="2.4"
                fill="none"
                strokeLinecap="round"
                filter="url(#waterGlow)"
                animate={{ opacity: isRaining ? [0.5, 0.96, 0.5] : [0.2, 0.45, 0.2] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              />
            ) : null}

            {isRaining ? (
              <WaterFlowParticles pathId="water-rain-tank" color="rgba(34,211,238,1)" amount={rainFlow} />
            ) : null}
          </svg>

          {isRaining ? (
            <div className="pointer-events-none absolute left-[65%] top-[3%] z-10 h-[55%] w-[25%]">
              {RAIN_DROP_OFFSETS.map((offset, index) => (
                <motion.span
                  key={`drop-${offset}`}
                  className="absolute top-0 h-2 w-1.5 rounded-full bg-cyan-200/85 shadow-[0_0_10px_rgba(34,211,238,0.65)]"
                  style={{ left: `${offset}%` }}
                  animate={{ y: [0, 16, 38, 64, 90], opacity: [0, 0.9, 0.9, 0.5, 0] }}
                  transition={{
                    duration: 1.8,
                    repeat: Infinity,
                    ease: 'easeIn',
                    delay: index * 0.14,
                  }}
                />
              ))}
            </div>
          ) : null}

          <WaterNode
            label={t('consumption.node.home')}
            value={currentLiters === null ? EMPTY_VALUE : `${formatNumber(Math.round(currentLiters))} L`}
            icon={<Home size={17} />}
            positionClassName="left-[50%] top-[35%]"
            accentClassName="bg-[radial-gradient(circle,rgba(125,211,252,0.4)_0%,transparent_72%)]"
            active={currentLiters !== null}
            large={true}
          />

          <WaterNode
            label={t('consumption.water.node.grid')}
            value={EMPTY_VALUE}
            icon={<Waves size={15} />}
            positionClassName="left-[18%] top-[62%]"
            accentClassName="bg-[radial-gradient(circle,rgba(56,189,248,0.42)_0%,transparent_72%)]"
            active={false}
          />

          {rainFlow !== null ? (
            <WaterNode
              label={t('consumption.water.node.rain')}
              value={`${formatNumber(rainFlow, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L/m`}
              icon={<CloudRain size={15} />}
              positionClassName="left-[78%] top-[22%]"
              accentClassName="bg-[radial-gradient(circle,rgba(34,211,238,0.44)_0%,transparent_72%)]"
              active={isRaining}
            />
          ) : null}

          <motion.div
            className="absolute left-1/2 top-[71%] z-20 h-48 w-36 -translate-x-1/2 -translate-y-1/2 rounded-[2rem] border border-cyan-100/30 bg-white/10 p-[3px] backdrop-blur-xl"
            animate={{
              boxShadow: [
                '0 0 0 rgba(34,211,238,0)',
                '0 0 34px rgba(34,211,238,0.3)',
                '0 0 0 rgba(34,211,238,0)',
              ],
            }}
            transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            <div className="relative h-full w-full overflow-hidden rounded-[1.75rem] border border-white/10 bg-white/[0.04]">
              <motion.div
                className="absolute bottom-0 left-0 w-full bg-gradient-to-t from-cyan-600/85 via-cyan-400/82 to-cyan-200/75"
                style={{ height: `${fillPct}%` }}
                animate={{ filter: ['brightness(1)', 'brightness(1.1)', 'brightness(1)'] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
              />

              <motion.div
                className="absolute left-[-28%] h-9 w-[160%] rounded-[45%] bg-cyan-100/45"
                style={{ bottom: `calc(${fillPct}% - 8px)` }}
                animate={{ x: [0, 26, 0] }}
                transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
              />
              <motion.div
                className="absolute left-[-20%] h-8 w-[145%] rounded-[42%] bg-cyan-200/25"
                style={{ bottom: `calc(${fillPct}% - 10px)` }}
                animate={{ x: [0, -22, 0] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
              />

              <div className="absolute inset-0 flex flex-col items-center justify-center text-cyan-100/90">
                <Droplets size={44} />
                <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-cyan-100/80">{t('consumption.water.tank')}</p>
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      {rainFlow === null ? (
        <div className="absolute bottom-5 left-1/2 z-40 -translate-x-1/2">
          <div className="rounded-full border border-white/10 bg-white/8 px-3 py-1.5 text-xs font-medium text-white/65 backdrop-blur-xl">
            {t('consumption.water.rainNotConfigured')}
          </div>
        </div>
      ) : null}

      <p className="absolute bottom-6 left-6 text-sm text-white/65">{t('consumption.water.visualization')}</p>
    </div>
  );

  const right = (
    <>
      <ChartCard title={t('consumption.water.chart.week')}>
        <ChartEmptyState />
      </ChartCard>

      <ChartCard title={t('consumption.water.chart.readings')}>
        {readings.length === 0 ? (
          <ChartEmptyState messageKey="consumption.chart.noReadings" />
        ) : (
          <div className="space-y-3 pt-2">
            {readings.map((row) => (
              <div
                key={row.labelKey}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3.5 py-2.5 text-sm"
              >
                <span className="min-w-0 truncate text-[color:var(--ui-text-secondary)]">{t(row.labelKey)}</span>
                <span className="shrink-0 font-semibold text-[color:var(--ui-text-primary)]">{row.value}</span>
              </div>
            ))}
          </div>
        )}
      </ChartCard>
    </>
  );

  return <DetailScaffold title={title} onBack={onBack} left={left} right={right} />;
}

export default AcquaDetail;
