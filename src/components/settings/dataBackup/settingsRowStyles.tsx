// The class names of the rows on the Configuration page, and the small
// square icon each row starts with.

import type { ComponentType } from 'react';

export const sectionShellClass = 'pb-6';
export const settingsGroupClass = 'dashboard-content-surface overflow-hidden rounded-xl';
export const settingsRowClass =
  'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left';
export const settingsDividerClass = 'border-t border-[color:var(--ui-separator)]';
export const settingsIconClass =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]';
export const settingsTitleClass = 'text-sm font-medium text-[color:var(--ui-text-primary)]';
export const settingsSubtitleClass =
  'mt-0.5 text-[11px] leading-snug text-[color:var(--ui-text-secondary)]';
export const subduedTextClass = 'text-[color:var(--ui-text-secondary)]';
export const subtleTextClass = 'text-[color:var(--ui-text-secondary)]';
export const errorTextClass = 'text-xs text-[color:var(--ui-danger)]';
export const buttonMotionClass =
  'transition-colors hover:bg-[color:var(--ui-fill-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-focus-ring)] disabled:hover:bg-transparent';
export const selectedMarkClass = 'shrink-0 text-[color:var(--ui-accent)]';

export const renderSettingsIcon = (
  Icon: ComponentType<{ size?: number; className?: string }>,
) => (
  <span className={settingsIconClass}>
    <Icon size={16} />
  </span>
);
