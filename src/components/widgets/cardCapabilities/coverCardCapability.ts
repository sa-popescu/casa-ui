// What the cover card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

export const COVER_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'cover',
  skeleton: 'cover',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.cover.mini' },
    { id: 'standard', previewVariant: 'standard', label: 'Standard', descriptionKey: 'builder.variant.cover.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.cover.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 2, h: 3 },
    xl: { w: 2, h: 3 },
    lg: { w: 2, h: 3 },
    md: { w: 2, h: 3 },
    sm: { w: 1, h: 3 },
    xs: { w: 1, h: 2 },
  },
  resolveVariantTarget(variant, { cols, breakpoint, isInsideStack }) {
    const safeCols = Math.max(1, Math.round(cols));
    const isMobile = breakpoint === 'sm' || breakpoint === 'xs';
    if (variant === 'mini') {
      return isMobile ? { w: 1, h: 1 } : { w: Math.min(safeCols, 2), h: 1 };
    }
    if (variant === 'standard') {
      return isMobile
        ? { w: 1, h: 2 }
        : { w: Math.min(safeCols, 2), h: 3 };
    }
    if (!isInsideStack && !isMobile && safeCols >= 3) return { w: 3, h: 3 };
    return { w: Math.min(safeCols, 2), h: 4 };
  },
  resolveDisplayVariant({ breakpoint, layout, isInsideStack }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    const isMobile = breakpoint === 'xs' || breakpoint === 'sm';
    if ((width >= 2 && height >= 4) || (width >= 3 && height >= 3 && !isInsideStack)) {
      return 'full';
    }
    if (width >= 2 && height >= 3) return 'standard';
    if (width <= 1 && height <= 1) return 'mini';
    if (!isMobile && width >= 2 && height <= 1) return 'mini';
    return 'compact';
  },
  resolvePixelDisplayVariant({ width, height }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if ((safeWidth >= 350 && safeHeight >= 160) || (safeWidth >= 176 && safeHeight >= 212)) {
      return 'full';
    }
    if (safeWidth >= 170 && safeHeight >= 148) return 'standard';
    if ((safeWidth >= 132 && safeHeight >= 72) || (safeWidth >= 88 && safeHeight >= 112)) {
      return 'compact';
    }
    return 'mini';
  },
};
