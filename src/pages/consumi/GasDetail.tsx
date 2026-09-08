import React from 'react';
import { motion } from 'framer-motion';
import { Flame } from 'lucide-react';
import { EMPTY_CONSUMPTION_DATA, type ConsumptionDashboardData } from '../../hooks/useConsumptionConfig';
import { ChartCard, ChartEmptyState, DetailScaffold, IntervalKey } from './shared';
import { NO_ORBITAL_DEVICES, OrbitalDevices } from './orbitalDevices';
import { useI18n } from '../../i18n/I18nProvider';

export function GasDetail({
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
  // No Home Assistant gas devices are wired to the orbital ring yet.
  const gasDevices = NO_ORBITAL_DEVICES;
  const gasTodayCubicMeters = (dashboardData ?? EMPTY_CONSUMPTION_DATA).gasTodayCubicMeters;

  const left = (
    <div className="relative h-full w-full overflow-hidden rounded-[1.5rem] bg-[#160e0a] bg-[radial-gradient(circle_at_center,rgba(251,146,60,0.2)_0%,#160e0a_74%)]">
      <div className="absolute inset-0 bg-[linear-gradient(140deg,rgba(255,255,255,0.07)_0%,rgba(255,255,255,0.02)_40%,rgba(15,23,42,0.22)_100%)]" />

      <OrbitalDevices devices={gasDevices} centerX={50} centerY={50} radius={25} />

      <div className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2">
        {[0, 0.38, 0.76].map((delay) => (
          <motion.div
            key={`gas-ring-${delay}`}
            className="absolute inset-0 rounded-full border border-orange-400/40"
            animate={{ scale: [1, 2.4], opacity: [0.56, 0] }}
            transition={{ duration: 2.3, repeat: Infinity, ease: 'easeOut', delay }}
          />
        ))}
        <motion.div
          className="absolute inset-0 z-10 rounded-full border border-white/20 bg-white/10 backdrop-blur-xl"
          animate={{ boxShadow: ['0 0 0 rgba(251,146,60,0)', '0 0 44px rgba(251,146,60,0.42)', '0 0 0 rgba(251,146,60,0)'] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
        >
          <div className="flex h-full w-full items-center justify-center text-orange-200">
            <Flame size={108} />
          </div>
        </motion.div>
      </div>

      <p className="absolute bottom-6 left-6 text-sm text-white/65">{t('consumption.gas.visualization')}</p>
    </div>
  );

  const right = (
    <>
      <ChartCard title={t('consumption.gas.chart.monthly')}>
        <ChartEmptyState />
      </ChartCard>

      <ChartCard title={t('consumption.gas.chart.today')}>
        {gasTodayCubicMeters === null ? (
          <ChartEmptyState messageKey="consumption.chart.noReadings" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center">
            <p className="text-4xl font-semibold tracking-tight text-[color:var(--ui-text-primary)]">
              {`${formatNumber(gasTodayCubicMeters, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m³`}
            </p>
            <p className="mt-2 text-xs uppercase tracking-[0.14em] text-[color:var(--ui-text-tertiary)]">
              {t('consumption.card.gas.today')}
            </p>
          </div>
        )}
      </ChartCard>
    </>
  );

  return <DetailScaffold title={title} onBack={onBack} left={left} right={right} />;
}

export default GasDetail;
