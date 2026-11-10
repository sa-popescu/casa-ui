// The photo header of the irrigation app: state, weather, rain protection
// and the stop button.

import { CloudRain, Droplets, Square, Thermometer } from 'lucide-react';
import { useI18n } from '../../../../i18n/I18nProvider';
import GlassToggle from '../../../ui/GlassToggle';
import { HeroMetric } from './IrrigationHeroMetric';
import type { IrrigationHeroProps } from './irrigationHeroProps';
import { NO_READING } from './irrigationNoReading';

const IRRIGATION_HERO_IMAGE = new URL(
  '../../../../assets/irrigation-smart-hero.jpg',
  import.meta.url,
).href;

export function IrrigationHero({
  masterTitle,
  masterIsRunning,
  masterControlAvailable,
  temperature,
  humidity,
  rainProbability,
  rainStatusLabel,
  rainSummaryTitle,
  rainSummaryDescription,
  rainSensorEnabled,
  rainSensorSyncing,
  onRainSensorToggle,
  onPrimaryAction,
}: IrrigationHeroProps) {
  const { t } = useI18n();
  return (
    <div
      data-testid="irrigation-progressive-hero"
      className="relative flex h-[15rem] flex-col overflow-hidden rounded-none text-white md:h-auto md:min-h-[28rem] md:rounded-xl"
    >
      <img
        src={IRRIGATION_HERO_IMAGE}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover object-center [will-change:transform] motion-reduce:!transform-none md:!transform-none"
        style={{
          transform: 'translate3d(0, calc(var(--irrigation-scroll-progress) * 18px), 0) scale(calc(1.045 - var(--irrigation-scroll-progress) * 0.045))',
          transformOrigin: 'center top',
        }}
      />
      <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,rgba(4,17,9,0.14)_5%,rgba(4,17,9,0.2)_38%,rgba(4,17,9,0.9)_100%)]" />
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_78%_16%,rgba(190,242,100,0.18),transparent_36%)]" />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black motion-reduce:hidden md:hidden"
        style={{ opacity: 'calc(var(--irrigation-scroll-progress) * 0.5)' }}
      />

      <div className="relative z-10 flex flex-1 flex-col px-4 pb-5 pt-[calc(var(--app-safe-top)+1.25rem)] sm:p-7 lg:p-8">
        <div
          data-testid="irrigation-progressive-header"
          className="flex items-end justify-between gap-4 motion-reduce:!opacity-100 motion-reduce:!transform-none md:!opacity-100 md:!transform-none"
          style={{
            opacity: 'calc(1 - var(--irrigation-scroll-progress) * 1.15)',
            transform: 'translate3d(0, calc(var(--irrigation-scroll-progress) * -24px), 0)',
          }}
        >
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">{t('irrigation.hero.eyebrow')}</p>
            <h1 className="mt-1 text-[2rem] font-semibold leading-none tracking-[-0.045em] sm:text-[2.7rem]">
              {masterIsRunning
                ? t('irrigation.hero.running')
                : masterControlAvailable
                  ? t('irrigation.hero.ready')
                  : t('irrigation.hero.unconfigured')}
            </h1>
            <p className="mt-2 line-clamp-1 text-xs text-white/72 sm:text-sm">{rainSummaryTitle}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[2.55rem] font-light leading-none tracking-[-0.06em] sm:text-5xl">{temperature === null ? NO_READING : `${temperature.toFixed(0)}°`}</p>
            <p className="mt-1 text-[11px] font-medium text-white/75">{rainStatusLabel}</p>
          </div>
        </div>

        <div className="mt-auto hidden pt-5 md:block">
          <div className="grid grid-cols-3 gap-2">
            <HeroMetric icon={Thermometer} label={t('irrigation.metric.temperature')} value={temperature === null ? NO_READING : `${temperature.toFixed(1)}°C`} />
            <HeroMetric icon={Droplets} label={t('irrigation.metric.humidity')} value={humidity === null ? NO_READING : `${humidity}%`} />
            <HeroMetric icon={CloudRain} label={t('irrigation.metric.rain')} value={rainProbability === undefined ? NO_READING : `${rainProbability}%`} />
          </div>

          {/* Over the photo the panel is a solid dark scrim, not blurred glass. */}
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/15 bg-black/60 p-3.5 sm:p-4">
          <div className="order-1 min-w-0 flex-1 px-1">
            <p className="truncate text-sm font-semibold">{masterTitle}</p>
            <p className="mt-0.5 truncate text-[10px] text-white/60">
              {masterIsRunning
                ? t('irrigation.manual.running')
                : masterControlAvailable
                  ? t('irrigation.manual.ready')
                  : t('irrigation.manual.unconfigured')}
            </p>
          </div>
          <div className="order-4 mt-1 flex w-full items-center justify-between gap-3 border-t border-white/12 pt-3">
            <div className="min-w-0">
              <p className="truncate text-[10px] font-semibold text-white/75">{t('irrigation.rain.protection')}</p>
              <p className="mt-0.5 truncate text-[9px] text-white/50">
                {rainSensorEnabled ? t('irrigation.rain.active') : t('irrigation.rain.disabled')}
              </p>
            </div>
            <GlassToggle
              checked={rainSensorEnabled}
              label={t('irrigation.rain.toggle')}
              onChange={onRainSensorToggle}
              busy={rainSensorSyncing}
              size="compact" className="touch-target-44"
            />
          </div>
          {masterIsRunning ? (
            <button
              type="button"
              onClick={onPrimaryAction}
              className="order-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-danger)] text-[color:var(--ui-danger-contrast)] transition-transform active:scale-95 motion-reduce:transition-none"
              aria-label={t('irrigation.action.stop')}
            >
              <Square className="h-4 w-4" fill="currentColor" />
            </button>
          ) : null}
          </div>

          <p className="mt-3 line-clamp-2 px-1 text-[11px] leading-4 text-white/55 sm:text-xs">
            {rainSummaryDescription}
          </p>
        </div>
      </div>
    </div>
  );
}
