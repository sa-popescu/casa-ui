/**
 * The alarm's shield: the round button that arms or disarms, the ring that
 * counts the exit delay down, the mode picker and the line of feedback.
 */
import { m, useReducedMotion } from 'framer-motion';
import { Shield } from 'lucide-react';
import GlassSegmentSelect from '../../../components/ui/GlassSegmentSelect';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { AlarmPickerOption } from './alarmModes';
import type { AlarmVisual } from './alarmVisuals';

const SHIELD_SIZE = 304;
const SHIELD_PROGRESS_RADIUS = 146;
const SHIELD_PROGRESS_CIRCUMFERENCE = 2 * Math.PI * SHIELD_PROGRESS_RADIUS;

export function SecurityMainShield({
  visual,
  statusLabel,
  isTransitioning,
  showDelayProgress,
  delayProgress,
  delayRemainingSeconds,
  onPrimaryAction,
  primaryActionLabel,
  activeState,
  onActionChange,
  alarmOptions,
  disabled,
  commandFeedback,
}: {
  visual: AlarmVisual;
  statusLabel: string;
  isTransitioning: boolean;
  showDelayProgress: boolean;
  delayProgress: number;
  delayRemainingSeconds: number;
  onPrimaryAction: () => void;
  primaryActionLabel: string;
  activeState: string;
  onActionChange: (nextState: string) => void;
  alarmOptions: readonly AlarmPickerOption[];
  disabled: boolean;
  commandFeedback: string;
}) {
  const { t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const Icon = visual.icon;
  // The halo only moves while the alarm is changing state (arming, an exit
  // delay, a command waiting for Home Assistant); at rest it holds still, and
  // with reduced motion it never moves.
  const haloAnimates = isTransitioning && !prefersReducedMotion;
  const haloAnimation = haloAnimates
    ? { boxShadow: `0 0 0 2px ${visual.pulseColor}`, opacity: [0.16, 0.42, 0.16], scale: [1, 1.04, 1] }
    : { boxShadow: `0 0 0 2px ${visual.pulseColor}`, opacity: isTransitioning ? 0.32 : 0.12, scale: 1 };
  const haloTransition = haloAnimates
    ? { duration: 2.8, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' as const }
    : { duration: 0 };
  return (
    <section className="dashboard-content-surface rounded-xl p-4 sm:rounded-xl sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold text-[color:var(--ui-text-primary)] sm:text-[1.45rem]">{t('security.shield.title')}</h2>
        </div>
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] sm:h-11 sm:w-11">
          <Shield className="h-4 w-4 text-[color:var(--ui-text-secondary)]" />
        </span>
      </div>

      <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] items-center gap-5 sm:mt-6">
        <div className="flex items-center justify-center py-2">
          <m.button
            type="button"
            onClick={onPrimaryAction}
            disabled={disabled}
            whileTap={disabled ? undefined : { scale: 0.985 }}
            className={cn(
              'relative flex aspect-square w-[clamp(11.5rem,52vw,16.5rem)] items-center justify-center rounded-full border',
              disabled ? 'cursor-not-allowed opacity-80' : 'cursor-pointer',
            )}
            animate={{ backgroundColor: visual.backgroundColor, borderColor: visual.borderColor, boxShadow: visual.boxShadow }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.55, ease: [0.22, 1, 0.36, 1] }}
            aria-label={`${statusLabel}. ${primaryActionLabel}`}
          >
            <m.div
              className="pointer-events-none absolute -inset-3 rounded-full sm:-inset-4"
              animate={haloAnimation}
              transition={haloTransition}
            />
            {showDelayProgress ? (
              <svg className="pointer-events-none absolute inset-0 h-full w-full -rotate-90" viewBox={`0 0 ${SHIELD_SIZE} ${SHIELD_SIZE}`} fill="none">
                <circle cx={SHIELD_SIZE / 2} cy={SHIELD_SIZE / 2} r={SHIELD_PROGRESS_RADIUS} style={{ stroke: 'var(--ui-fill-primary)' }} strokeWidth="4.5" />
                <m.circle
                  cx={SHIELD_SIZE / 2}
                  cy={SHIELD_SIZE / 2}
                  r={SHIELD_PROGRESS_RADIUS}
                  stroke={visual.ringColor}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={SHIELD_PROGRESS_CIRCUMFERENCE}
                  animate={{ strokeDashoffset: SHIELD_PROGRESS_CIRCUMFERENCE * (1 - delayProgress) }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: 'linear' }}
                />
              </svg>
            ) : null}
            <div className="relative z-10 flex max-w-[80%] flex-col items-center text-center">
              <Icon className={cn('h-12 w-12 text-[color:var(--ui-text-primary)] sm:h-14 sm:w-14', isTransitioning && !prefersReducedMotion ? 'animate-spin' : '')} />
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-primary)] sm:text-xs">{statusLabel}</p>
              <p className="mt-1.5 text-[11px] leading-snug text-[color:var(--ui-text-secondary)] sm:text-xs">{t(visual.helperKey)}</p>
              {showDelayProgress ? <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--ui-text-secondary)]">{t('security.shield.exitDelay', { seconds: delayRemainingSeconds })}</p> : null}
            </div>
          </m.button>
        </div>

        <div className="min-w-0">
          <GlassSegmentSelect
            ariaLabel={t('alarm.card.modeAria')}
            options={alarmOptions.map((option) => {
              const OptionIcon = option.icon;
              return {
                value: option.value,
                label: <OptionIcon className="h-4 w-4" />,
                ariaLabel: option.label,
                title: option.label,
              };
            })}
            value={alarmOptions.some((option) => option.value === activeState) ? activeState : undefined}
            onChange={onActionChange}
            disabled={disabled}
            minOptionWidth="2.8rem"
            scrollable
            optionClassName="h-10 px-2 sm:h-11 sm:px-3"
          />

          {commandFeedback ? (
            <p className="mt-3 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-3 py-2 text-xs text-[color:var(--ui-text-secondary)]" role="status">
              {commandFeedback}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
