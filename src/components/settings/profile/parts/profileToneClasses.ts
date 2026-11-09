// The icon tile classes the Profile page uses for a good or a worrying state,
// shared by its rows and the device confirmation card.

// Status colours from the theme, so they keep their contrast on white too.
export const TONE_ICON_CLASS = {
  success:
    'border-[color:color-mix(in_srgb,var(--ui-success)_28%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-success)_12%,transparent)] text-[color:var(--ui-success)]',
  warning:
    'border-[color:color-mix(in_srgb,var(--ui-warning)_28%,transparent)] bg-[color:color-mix(in_srgb,var(--ui-warning)_12%,transparent)] text-[color:var(--ui-warning)]',
} as const;
