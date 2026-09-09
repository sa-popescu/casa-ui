/**
 * Renders how long a state has been true, next to the state a card already
 * shows: "on · for 3 hr", "closed · since 08:40".
 *
 * It costs no request. Everything it needs arrives with the entity, so this can
 * be dropped onto any card that has the entity object to hand.
 *
 * The two honest refusals are first-class here, not afterthoughts:
 *   - a state restored when Home Assistant started renders "Since restart",
 *     with the reason in its tooltip, because the real duration is unknowable;
 *   - an entity with no `last_changed` renders nothing at all by default,
 *     rather than a fabricated zero.
 */

import clsx from 'clsx';
import { useI18n } from '../../i18n/I18nProvider';
import { useStateDuration } from '../../hooks/useStateDuration';
import type { HomeAssistantStartup } from '../../utils/haStartup';
import type { DurationPhrasing } from '../../utils/stateDuration';

export type StateDurationLabelProps = {
  /** Usually `entity.rawAttributes?.__last_changed`. */
  lastChanged?: unknown;
  /** From `useHomeAssistantStartup`. Without it, a restored state is not detected. */
  startup?: HomeAssistantStartup | null;
  phrasing?: DurationPhrasing;
  /** Renders an explicit "no timestamp" note instead of nothing. */
  showUnknown?: boolean;
  /** Pauses the shared clock for a card that is not visible. */
  enabled?: boolean;
  className?: string;
};

export function StateDurationLabel({
  lastChanged,
  startup,
  phrasing = 'auto',
  showUnknown = false,
  enabled = true,
  className,
}: StateDurationLabelProps) {
  const { t } = useI18n();
  const { result, label, absoluteLabel } = useStateDuration({
    lastChanged,
    startup,
    phrasing,
    enabled,
  });

  if (result.kind === 'unknown') {
    if (!showUnknown) return null;
    return (
      <span className={clsx('text-[color:var(--ui-text-tertiary)]', className)}>
        {t('activity.duration.unknown')}
      </span>
    );
  }

  const isRestored = result.kind === 'restored';

  return (
    <span
      className={clsx(
        isRestored ? 'text-[color:var(--ui-text-tertiary)]' : 'text-[color:var(--ui-text-secondary)]',
        className,
      )}
      title={isRestored ? t('activity.duration.sinceRestartHint') : absoluteLabel}
    >
      {label}
    </span>
  );
}

export default StateDurationLabel;
