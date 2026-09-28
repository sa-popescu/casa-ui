export const CONTEXT_PANEL_LAYOUT = {
  // The detail sheet around the panels already has the page padding.
  shell:
    'flex flex-col gap-3 pb-[max(1rem,var(--app-safe-bottom))]',
  section:
    'context-content-surface rounded-xl p-4',
  sectionSoft:
    'context-content-surface-soft rounded-xl p-4',
  sectionCompact:
    'context-content-surface-soft rounded-xl p-3',
  rail:
    'inline-flex w-full max-w-full items-center gap-1.5 overflow-x-auto overscroll-contain [scrollbar-width:none] [-ms-overflow-style:none] [touch-action:pan-x] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden',
  adaptiveGridTwo: 'grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5',
} as const;
