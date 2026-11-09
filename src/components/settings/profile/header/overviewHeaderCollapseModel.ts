// How far the overview's header has collapsed, as pure functions: the
// progress for a scroll position, when a new progress is worth a render, when
// the header counts as collapsed, and where the small identity beside the
// back button sits on the way there.

/**
 * Nothing happens for the first 20 px of scrolling; the header is fully
 * collapsed at 96 px.
 */
export function collapseProgressForScroll(scrollTop: number): number {
  return Math.min(1, Math.max(0, (scrollTop - 20) / 76));
}

/**
 * A change under half a percent (less than half a pixel of scrolling) keeps
 * the current progress, so the page does not render again for it.
 */
export function settleCollapseProgress(current: number, nextProgress: number): number {
  return Math.abs(current - nextProgress) < 0.005 ? current : nextProgress;
}

export function isOverviewHeaderCollapsed(collapseProgress: number): boolean {
  return collapseProgress >= 0.98;
}

/**
 * As the header collapses, the identity slides into place from a little to
 * the left and below, growing from 90% to its full size.
 */
export function collapsedIdentityTransform(collapseProgress: number): string {
  return `translate3d(${Math.round((1 - collapseProgress) * -14)}px, ${Math.round(
    (1 - collapseProgress) * 4,
  )}px, 0) scale(${0.9 + collapseProgress * 0.1})`;
}
