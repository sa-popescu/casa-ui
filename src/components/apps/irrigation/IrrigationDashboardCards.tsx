import type { LucideIcon } from 'lucide-react';
import {
  CalendarDays,
  ChevronRight,
  CloudRain,
  Clock3,
  Droplets,
  LoaderCircle,
  Minus,
  Play,
  Plus,
  Settings2,
  Sprout,
  Square,
  Thermometer,
} from 'lucide-react';
import GlassToggle from '../../ui/GlassToggle';
import { IRRIGATION_ABSOLUTE_MAX_DURATION_MIN } from './irrigationConfigurationModel';
import { resolveSoilMoistureLevel, SOIL_MOISTURE_COPY, type SoilMoistureLevel } from './irrigationSoilMoisture';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';

/** Monday-first weekday initials for the weekly consumption sparkline. */
const WEEKDAY_INITIAL_KEYS: readonly TranslationKey[] = [
  'irrigation.weekday.mon',
  'irrigation.weekday.tue',
  'irrigation.weekday.wed',
  'irrigation.weekday.thu',
  'irrigation.weekday.fri',
  'irrigation.weekday.sat',
  'irrigation.weekday.sun',
];

const IRRIGATION_HERO_IMAGE = new URL(
  '../../../assets/irrigation-smart-hero.jpg',
  import.meta.url,
).href;

/** Placeholder for a metric no configured entity has reported. */
const NO_READING = '—';

type IrrigationHeroProps = {
  masterTitle: string;
  /** True only while a zone entity reports on. */
  masterIsRunning: boolean;
  /** False while no zone points at an entity: then there is nothing to command. */
  masterControlAvailable: boolean;
  /** Null until an outdoor temperature sensor is configured and reporting. */
  temperature: number | null;
  /** Null until an outdoor humidity sensor is configured and reporting. */
  humidity: number | null;
  rainProbability?: number;
  rainStatusLabel: string;
  rainSummaryTitle: string;
  rainSummaryDescription: string;
  rainSensorEnabled: boolean;
  rainSensorSyncing: boolean;
  onRainSensorToggle: () => void;
  /**
   * Stops every zone that is running. There is deliberately no "start all":
   * opening every valve at once can ask for more water than the supply gives,
   * so starting stays on the zones themselves.
   */
  onPrimaryAction: () => void;
};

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

export function IrrigationMobileOverview({
  masterTitle,
  masterIsRunning,
  masterControlAvailable,
  temperature,
  humidity,
  rainProbability,
  rainSensorEnabled,
  rainSensorSyncing,
  onRainSensorToggle,
  onPrimaryAction,
  onConfigure,
}: IrrigationHeroProps & { onConfigure?: () => void }) {
  const { t } = useI18n();
  return (
    <div data-testid="irrigation-mobile-overview" className="space-y-3 md:hidden">
      <section className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)]">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.system')}</p>
              {onConfigure ? (
                <button type="button" onClick={onConfigure} className="liquid-glass-control -my-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-label={t('irrigation.configure')}>
                  <Settings2 className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            <h2 className="mt-1 truncate text-lg font-semibold tracking-[-0.03em]">{masterTitle}</h2>
            <p className="mt-0.5 truncate text-[10px] text-[color:var(--ui-text-secondary)]">
              {masterIsRunning
                ? t('irrigation.manual.running')
                : masterControlAvailable
                  ? t('irrigation.manual.ready')
                  : t('irrigation.manual.unconfigured')}
            </p>
          </div>
          {masterIsRunning ? (
            <button
              type="button"
              onClick={onPrimaryAction}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--ui-danger)] text-[color:var(--ui-danger-contrast)] transition-transform active:scale-95 motion-reduce:transition-none"
              aria-label={t('irrigation.action.stop')}
            >
              <Square className="h-4 w-4" fill="currentColor" />
            </button>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 border-t border-[color:var(--ui-separator)] pt-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{t('irrigation.rain.protection')}</p>
            <p className="mt-0.5 truncate text-[10px] text-[color:var(--ui-text-secondary)]">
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
      </section>

      <div className="grid grid-cols-3 gap-2">
        <SheetMetric icon={Thermometer} label={t('irrigation.metric.temperature')} value={temperature === null ? NO_READING : `${temperature.toFixed(1)}°C`} />
        <SheetMetric icon={Droplets} label={t('irrigation.metric.humidity')} value={humidity === null ? NO_READING : `${humidity}%`} />
        <SheetMetric icon={CloudRain} label={t('irrigation.metric.rain')} value={rainProbability === undefined ? NO_READING : `${rainProbability}%`} />
      </div>
    </div>
  );
}

function SheetMetric({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] px-2 py-3 text-center text-[color:var(--ui-text-primary)]">
      <Icon className="mx-auto h-4 w-4 text-[color:var(--ui-tone-power-text)]" strokeWidth={1.8} aria-hidden="true" />
      <p className="mt-1 truncate text-[9px] text-[color:var(--ui-text-secondary)]">{label}</p>
      <p className="mt-0.5 truncate text-xs font-semibold">{value}</p>
    </div>
  );
}

function HeroMetric({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/15 bg-black/50 px-2 py-2.5 text-center sm:px-3 sm:py-3">
      <Icon className="mx-auto h-4 w-4 text-lime-200" strokeWidth={1.8} />
      <p className="mt-1 truncate text-[9px] text-white/58 sm:text-[10px]">{label}</p>
      <p className="mt-0.5 truncate text-xs font-semibold text-white sm:text-sm">{value}</p>
    </div>
  );
}

type MoistureCardProps = {
  /** Null until a soil moisture sensor is configured and reporting. */
  value: number | null;
  description: string;
};

const SOIL_MOISTURE_TONES: Readonly<Record<SoilMoistureLevel, string>> = {
  none: 'var(--ui-fill-secondary)',
  dry: 'var(--ui-warning)',
  ideal: 'var(--ui-success)',
  wet: 'var(--ui-info)',
};

export function IrrigationMoistureCard({ value, description }: MoistureCardProps) {
  const { t } = useI18n();
  const level = resolveSoilMoistureLevel(value);
  const tone = SOIL_MOISTURE_TONES[level];
  return (
    <div className="flex h-full items-center gap-4 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] sm:p-5">
      <div
        className="relative flex h-[5.25rem] w-[5.25rem] shrink-0 items-center justify-center rounded-full"
        style={{ background: `conic-gradient(${tone} ${(value ?? 0) * 3.6}deg, var(--ui-fill-secondary) 0deg)` }}
      >
        <span className="absolute inset-[7px] rounded-full bg-[color:var(--ui-surface-primary)]" />
        <span className="relative text-lg font-semibold tracking-[-0.04em]">{value === null ? NO_READING : `${value}%`}</span>
      </div>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.soil.health')}</p>
        <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em]">{t(SOIL_MOISTURE_COPY[level].headingKey)}</h2>
        <p className="mt-1 line-clamp-2 text-xs leading-4 text-[color:var(--ui-text-secondary)]">{description}</p>
      </div>
    </div>
  );
}

type ZonesEmptyStateProps = {
  /** Omitted when the viewer cannot change the shared configuration. */
  onAddZone?: () => void;
};

/**
 * First run, and the state a home lands in after removing its last zone. It
 * says what a zone is made of — one valve or switch entity — and opens the
 * zone editor, instead of describing a garden nobody has connected yet.
 */
export function IrrigationZonesEmptyState({ onAddZone }: ZonesEmptyStateProps) {
  const { t } = useI18n();
  return (
    <div
      data-testid="irrigation-zones-empty"
      className="flex min-h-[12.25rem] flex-col items-center justify-center rounded-xl border border-dashed border-[color:var(--ui-border)] px-6 py-8 text-center"
    >
      <span className="liquid-glass-control flex h-12 w-12 items-center justify-center rounded-full">
        <Sprout className="h-5 w-5 text-[color:var(--ui-text-secondary)]" />
      </span>
      <h3 className="mt-4 text-base font-semibold text-[color:var(--ui-text-primary)]">{t('irrigation.zones.emptyTitle')}</h3>
      <p className="mt-1 max-w-sm text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('irrigation.zones.emptyDescription')}</p>
      {onAddZone ? (
        <button
          type="button"
          onClick={onAddZone}
          className="liquid-glass-control mt-4 inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-xs font-semibold"
        >
          <Plus className="h-4 w-4" /> {t('irrigation.zones.emptyAction')}
        </button>
      ) : (
        <p className="mt-3 text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.zones.emptyPermission')}</p>
      )}
    </div>
  );
}

export type IrrigationZoneCardModel = {
  id: string;
  name: string;
  detail: string;
  status: string;
  progress: number;
  icon: LucideIcon;
  manualDurationMin: number;
  maximumManualDurationMin?: number;
  manualRemainingSeconds: number;
  isManualActive: boolean;
  isCommandPending?: boolean;
  entityId: string;
};

type ZoneCardProps = {
  zone: IrrigationZoneCardModel;
  onProgram: () => void;
  onDurationChange: (value: number) => void;
  onManualToggle: () => void;
};

const ZONE_STATUS_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  active: 'irrigation.zones.running',
  alert: 'irrigation.zones.attention',
  scheduled: 'irrigation.zones.scheduled',
  idle: 'irrigation.zones.waiting',
};

export function IrrigationZoneCard({ zone, onProgram, onDurationChange, onManualToggle }: ZoneCardProps) {
  const { t } = useI18n();
  const Icon = zone.icon;
  const isAlert = zone.status === 'alert';
  const isActive = zone.status === 'active' || zone.isManualActive;
  const isScheduled = zone.status === 'scheduled';
  const incomplete = !zone.entityId;
  const accent = isAlert ? 'var(--ui-danger)' : isScheduled ? 'var(--ui-warning)' : 'var(--ui-success)';
  const dotColor = isAlert || isScheduled || isActive ? accent : 'var(--ui-text-tertiary)';
  const statusLabel = t(ZONE_STATUS_LABEL_KEYS[isActive ? 'active' : zone.status] ?? 'irrigation.zones.waiting');
  const progress = zone.isManualActive ? zone.progress : isActive ? Math.max(12, zone.progress) : 0;

  return (
    <article className="flex min-h-[12.25rem] flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-3.5 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] sm:min-h-[13rem] sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[color:var(--ui-tone-power-bg)] text-[color:var(--ui-tone-power-text)]">
          <Icon className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
        </span>
        <span className="mt-1 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: dotColor }} role="img" aria-label={statusLabel} title={statusLabel} />
      </div>

      <div className="mt-3 min-w-0">
        <h3 className="truncate text-sm font-semibold sm:text-base">{zone.name}</h3>
        <p className="mt-1 line-clamp-2 min-h-8 text-[10px] leading-4 text-[color:var(--ui-text-secondary)] sm:text-[11px]">{incomplete ? t('irrigation.zone.configure') : zone.detail}</p>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[color:var(--ui-fill-secondary)]">
        <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${progress}%`, backgroundColor: accent }} />
      </div>

      <div className="mt-auto flex items-center gap-1.5 pt-3">
        <button
          type="button"
          onClick={onProgram}
          disabled={incomplete}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)] disabled:opacity-35"
          aria-label={t('irrigation.zone.program', { name: zone.name })}
        >
          <Clock3 className="h-4 w-4" />
        </button>
        <div className="flex h-11 min-w-0 flex-1 items-center justify-between rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)]">
          <button type="button" onClick={() => onDurationChange(zone.manualDurationMin - 1)} disabled={zone.manualDurationMin <= 1 || isAlert} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30" aria-label={t('irrigation.zone.timerDecrease', { name: zone.name })}>
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-0 text-xs font-semibold tabular-nums">{zone.isManualActive ? `${Math.ceil(zone.manualRemainingSeconds / 60)}m` : `${zone.manualDurationMin}m`}</span>
          <button type="button" onClick={() => onDurationChange(zone.manualDurationMin + 1)} disabled={zone.manualDurationMin >= (zone.maximumManualDurationMin ?? IRRIGATION_ABSOLUTE_MAX_DURATION_MIN) || isAlert} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30" aria-label={t('irrigation.zone.timerIncrease', { name: zone.name })}>
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onManualToggle}
          disabled={isAlert || incomplete || zone.isCommandPending}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-35 ${zone.isManualActive ? 'bg-[color:var(--ui-danger)] text-[color:var(--ui-danger-contrast)]' : 'bg-[color:var(--ui-tone-power-icon-bg)] text-[color:var(--ui-tone-power-icon)]'}`}
          aria-label={zone.isCommandPending ? t('irrigation.zone.pending', { name: zone.name }) : zone.isManualActive ? t('irrigation.zone.stop', { name: zone.name }) : t('irrigation.zone.start', { name: zone.name })}
        >
          {zone.isCommandPending ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : zone.isManualActive ? <Square className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
        </button>
      </div>
    </article>
  );
}

type UsageCardProps = {
  /** Null when no water meter is configured, so nothing is invented. */
  usage: number | null;
  average: number | null;
  savingsLabel: string | null;
  positiveSavings: boolean;
  bars: readonly number[];
};

type ZonesSnapshotCardProps = {
  zones: IrrigationZoneCardModel[];
  nextCycleLabel: string;
  onOpen: () => void;
};

export function IrrigationZonesSnapshotCard({ zones, nextCycleLabel, onOpen }: ZonesSnapshotCardProps) {
  const { t } = useI18n();
  const activeCount = zones.filter((zone) => zone.status === 'active' || zone.isManualActive).length;
  const alertCount = zones.filter((zone) => zone.status === 'alert').length;
  const visibleZones = zones.slice(0, 5);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full min-h-[11.5rem] w-full flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-left text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] transition-transform active:scale-[0.99] sm:p-5"
      aria-label={t('irrigation.zones.open')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.zones.eyebrow')}</p>
          <h2 className="mt-1 text-xl font-semibold tracking-[-0.035em]">{t('irrigation.zones.title')}</h2>
        </div>
        <span className="rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[10px] font-semibold text-[color:var(--ui-text-secondary)]">{zones.length}</span>
      </div>

      {zones.length === 0 ? (
        <div className="mt-4 flex min-h-[4rem] flex-1 items-center rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.zones.emptyTitle')}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-2 xl:grid-cols-5">
          {visibleZones.map((zone, index) => {
            const Icon = zone.icon;
            const tone = zone.status === 'alert' ? 'var(--ui-danger)' : zone.status === 'active' || zone.isManualActive ? 'var(--ui-success)' : 'var(--ui-text-tertiary)';
            const statusLabel = zone.status === 'alert' ? t('irrigation.zones.attention') : zone.status === 'active' || zone.isManualActive ? t('irrigation.zones.running') : t('irrigation.zones.waiting');
            return (
              <span key={zone.id} className={`${index > 2 ? 'hidden xl:flex' : 'flex'} min-w-0 flex-col rounded-xl bg-[color:var(--ui-fill-tertiary)] px-2.5 py-2.5 xl:min-h-[5.75rem]`}>
                <span className="flex items-center justify-between gap-1.5">
                  <Icon className="h-3.5 w-3.5 text-[color:var(--ui-tone-power-text)]" aria-hidden="true" />
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone }} role="img" aria-label={statusLabel} />
                </span>
                <span className="mt-2 block truncate text-[10px] font-semibold xl:text-xs">{zone.name}</span>
                <span className="mt-auto hidden truncate pt-1 text-[9px] text-[color:var(--ui-text-tertiary)] xl:block">{statusLabel}</span>
              </span>
            );
          })}
        </div>
      )}

      <div className="mt-auto flex items-end justify-between gap-3 pt-3">
        <div className="min-w-0">
          <p className="truncate text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.zones.next')}</p>
          <p className="mt-0.5 truncate text-xs font-semibold">{nextCycleLabel}</p>
        </div>
        <p className="shrink-0 text-[10px] font-semibold text-[color:var(--ui-text-secondary)]">
          {activeCount ? t(activeCount === 1 ? 'irrigation.zones.activeOne' : 'irrigation.zones.activeMany', { count: activeCount }) : t('irrigation.zones.allStopped')}{alertCount ? ` · ${t('irrigation.zones.alerts', { count: alertCount })}` : ''}
        </p>
      </div>
    </button>
  );
}

export type IrrigationScheduleSnapshotItem = {
  id: string;
  name: string;
  when: string;
  durationMin: number;
};

type ScheduleSnapshotCardProps = {
  items: IrrigationScheduleSnapshotItem[];
  onOpen: () => void;
};

export function IrrigationScheduleSnapshotCard({ items, onOpen }: ScheduleSnapshotCardProps) {
  const { t } = useI18n();
  const visibleItems = items.slice(0, 3);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full min-h-0 w-full flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-left text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] transition-transform active:scale-[0.99] sm:p-5"
      aria-label={t('irrigation.schedule.open')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.schedule.eyebrow')}</p>
          <h2 className="mt-1 text-lg font-semibold tracking-[-0.035em]">{t('irrigation.schedule.next')}</h2>
        </div>
        <CalendarDays className="h-4 w-4 text-[color:var(--app-workspace-accent)]" />
      </div>

      {visibleItems.length ? (
        <div className="mt-3 min-h-0 flex-1 space-y-1.5 overflow-hidden">
          {visibleItems.map((item, index) => (
            <span key={item.id} className={`${index > 1 ? 'hidden 2xl:flex' : 'flex'} items-center gap-2 rounded-xl bg-[color:var(--ui-fill-tertiary)] px-2.5 py-2`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${index === 0 ? 'bg-[color:var(--app-workspace-accent)]' : 'bg-[color:var(--ui-text-tertiary)]'}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[10px] font-semibold">{item.name}</span>
                <span className="block truncate text-[9px] text-[color:var(--ui-text-tertiary)]">{item.when}</span>
              </span>
              <span className="shrink-0 text-[9px] font-semibold text-[color:var(--ui-text-secondary)]">{item.durationMin} min</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="mt-3 flex min-h-0 flex-1 items-center rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.schedule.empty')}
        </div>
      )}

      <span className="mt-2 flex items-center justify-end gap-1 text-[10px] font-semibold text-[color:var(--app-workspace-accent)]">
        {t('irrigation.schedule.full')}
        <ChevronRight className="h-3 w-3" />
      </span>
    </button>
  );
}

type ConsumptionSnapshotCardProps = UsageCardProps & {
  onOpen: () => void;
};

export function IrrigationConsumptionSnapshotCard({
  usage,
  average,
  savingsLabel,
  positiveSavings,
  bars,
  onOpen,
}: ConsumptionSnapshotCardProps) {
  const { t, formatNumber } = useI18n();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-full min-h-[11.5rem] w-full flex-col rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-left text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] transition-transform active:scale-[0.99] sm:p-5"
      aria-label={t('irrigation.usage.open')}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.week')}</p>
          <p className="mt-1 text-2xl font-semibold tracking-[-0.045em]">
            {usage === null ? '—' : `${formatNumber(usage)} L`}
          </p>
        </div>
        {savingsLabel ? (
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${positiveSavings ? 'bg-[color:var(--ui-tone-power-bg)] text-[color:var(--ui-tone-power-text)]' : 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]'}`}>{savingsLabel}</span>
        ) : null}
      </div>

      {bars.length ? (
        <div className="mt-4 flex min-h-[4rem] flex-1 flex-col" aria-hidden="true">
          <div className="flex min-h-0 flex-1 items-end gap-1.5">
            {bars.map((value, index) => (
              <span key={`${value}-${index}`} className="block min-w-0 flex-1 rounded-full bg-[color:var(--ui-tone-power-icon-bg)]" style={{ height: `${Math.max(14, value)}%`, opacity: index === 3 ? 1 : 0.55 }} />
            ))}
          </div>
          <div className="mt-2 hidden grid-cols-7 text-center text-[8px] font-semibold text-[color:var(--ui-text-tertiary)] xl:grid">
            {WEEKDAY_INITIAL_KEYS.map((dayKey) => <span key={dayKey}>{t(dayKey)}</span>)}
          </div>
        </div>
      ) : (
        <div className="mt-4 flex min-h-[4rem] flex-1 items-center rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.usage.empty')}
        </div>
      )}

      <div className="mt-auto flex items-end justify-between gap-3 pt-3">
        <div>
          <p className="text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.averageWeek')}</p>
          <p className="mt-0.5 text-xs font-semibold">
            {average === null ? t('irrigation.usage.noMeter') : `${formatNumber(average)} L`}
          </p>
        </div>
        <span className="text-[10px] font-semibold text-[color:var(--app-workspace-accent)]">{t('irrigation.usage.openDetail')}</span>
      </div>
    </button>
  );
}

export function IrrigationUsageCard({ usage, average, savingsLabel, positiveSavings, bars }: UsageCardProps) {
  const { t, formatNumber } = useI18n();
  const usageVsAverage =
    usage === null || average === null
      ? null
      : Math.max(0, Math.min(999, Math.round((usage / Math.max(average, 1)) * 100)));
  return (
    <div className="h-full rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-primary)] p-4 text-[color:var(--ui-text-primary)] shadow-[var(--ui-shadow-card)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.weekly')}</p>
          <p className="mt-1 text-2xl font-semibold tracking-[-0.04em]">
            {usageVsAverage === null ? '—' : `${usageVsAverage}%`}
          </p>
          <p className="text-[10px] text-[color:var(--ui-text-tertiary)]">
            {usageVsAverage === null ? t('irrigation.usage.noMeter') : t('irrigation.usage.ofAverage')}
          </p>
        </div>
        {savingsLabel ? (
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${positiveSavings ? 'bg-[color:var(--ui-tone-power-bg)] text-[color:var(--ui-tone-power-text)]' : 'bg-[color:color-mix(in_srgb,var(--ui-danger)_12%,transparent)] text-[color:var(--ui-danger)]'}`}>
            {savingsLabel}
          </span>
        ) : null}
      </div>
      <div className="mt-4 flex h-14 items-end gap-1">
        {bars.map((value, index) => (
          <span key={`${value}-${index}`} className="block min-w-0 flex-1 rounded-full bg-[color:var(--ui-tone-power-icon-bg)]" style={{ height: `${Math.max(14, value)}%`, opacity: index === 3 ? 1 : 0.55 }} />
        ))}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] text-[color:var(--ui-text-tertiary)]">{t('irrigation.usage.water')}</p>
          <p className="mt-0.5 text-lg font-semibold">
            {usage === null ? '—' : `${formatNumber(usage)} L`}
          </p>
        </div>
        <p className="text-right text-[10px] text-[color:var(--ui-text-secondary)]">
          {t('irrigation.usage.averageWeek')}
          <br />
          {average === null ? '—' : `${formatNumber(average)} L`}
        </p>
      </div>
    </div>
  );
}
