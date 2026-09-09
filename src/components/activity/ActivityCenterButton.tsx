/**
 * Self-contained entry point for the activity feed, shaped exactly like
 * XsNotificationBell: it owns its open state and restores focus to itself on
 * close, so a host only has to render it.
 *
 * It appears in two places, both of which already exist and neither of which is
 * a navigation tab: the dashboard header cluster next to the bell on a phone,
 * and the LeftSidebar utility rail next to the bell on a desktop. Same
 * component, same panel, so the two can never drift.
 */

import { useRef, useState } from 'react';
import clsx from 'clsx';
import { History } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { ActivityCenter } from './ActivityCenter';
import type { ActivityCenterProps } from './ActivityCenter';

export type ActivityCenterButtonProps = Omit<ActivityCenterProps, 'isOpen' | 'onClose'> & {
  /** `header` matches the glass pill in the dashboard header; `rail` the sidebar. */
  variant?: 'header' | 'rail';
  iconSize?: number;
  className?: string;
};

export function ActivityCenterButton({
  variant = 'header',
  iconSize,
  className,
  ...panelProps
}: ActivityCenterButtonProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const resolvedIconSize = iconSize ?? (variant === 'header' ? 17 : 18);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={t('activity.open')}
        aria-expanded={isOpen}
        title={t('activity.title')}
        className={clsx(
          variant === 'header'
            ? 'liquid-glass-control inline-flex h-11 w-11 items-center justify-center text-[color:var(--ui-text-primary)] transition-all hover:brightness-110 active:scale-95'
            : 'flex h-11 w-11 items-center justify-center rounded-2xl transition-colors',
          variant === 'rail' &&
            (isOpen
              ? 'liquid-glass-selection text-[color:var(--ui-accent)]'
              : 'text-[color:var(--ui-text-secondary)] hover:bg-[color:var(--ui-fill-tertiary)] hover:text-[color:var(--ui-text-primary)]'),
          className,
        )}
      >
        <History size={resolvedIconSize} aria-hidden />
      </button>

      <ActivityCenter
        {...panelProps}
        isOpen={isOpen}
        onClose={() => {
          setIsOpen(false);
          // Matches XsNotificationBell: the panel unmounts before focus can be
          // returned synchronously.
          window.setTimeout(() => triggerRef.current?.focus(), 0);
        }}
      />
    </>
  );
}

export default ActivityCenterButton;
