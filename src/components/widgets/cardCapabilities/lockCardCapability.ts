// What the lock card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

export const LOCK_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'lock',
  skeleton: 'lock',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.lock.mini' },
    { id: 'standard', previewVariant: 'compact', label: 'Standard', descriptionKey: 'builder.variant.lock.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.lock.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 2, h: 3 },
    xl: { w: 2, h: 3 },
    lg: { w: 2, h: 2 },
    md: { w: 2, h: 2 },
    sm: { w: 1, h: 2 },
    xs: { w: 1, h: 1 },
  },
  resolveVariantTarget(variant, { cols, breakpoint, isInsideStack }) {
    const safeCols = Math.max(1, Math.round(cols));
    const isMobile = breakpoint === 'sm' || breakpoint === 'xs';
    if (variant === 'mini') return { w: 1, h: breakpoint === 'xs' ? 1 : 2 };
    if (variant === 'standard') return { w: Math.min(safeCols, 2), h: 2 };
    if (!isInsideStack && !isMobile && safeCols >= 3) return { w: 3, h: 2 };
    return { w: Math.min(safeCols, 2), h: 4 };
  },
  resolveDisplayVariant({ layout, isInsideStack }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    if ((width >= 2 && height >= 4) || (width >= 3 && height >= 2 && !isInsideStack)) {
      return 'full';
    }
    if (width >= 2 && height >= 3) return 'standard';
    if (width <= 1 && height <= 2) return 'mini';
    return 'compact';
  },
  resolvePixelDisplayVariant({ width, height }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if ((safeWidth >= 250 && safeHeight >= 188) || (safeWidth >= 176 && safeHeight >= 212)) {
      return 'full';
    }
    if (safeWidth >= 170 && safeHeight >= 160) return 'standard';
    if (safeWidth >= 132 && safeHeight >= 44) return 'compact';
    return 'mini';
  },
};
