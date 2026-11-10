// What the media card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

export const MEDIA_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'media',
  skeleton: 'media',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.media.mini' },
    { id: 'standard', previewVariant: 'standard', label: 'Standard', descriptionKey: 'builder.variant.media.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.media.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 2, h: 3 },
    xl: { w: 2, h: 3 },
    lg: { w: 2, h: 3 },
    md: { w: 2, h: 3 },
    sm: { w: 1, h: 3 },
    xs: { w: 2, h: 3 },
  },
  resolveVariantTarget(variant, { cols, breakpoint }) {
    const safeCols = Math.max(1, Math.round(cols));
    const isMobile = breakpoint === 'sm' || breakpoint === 'xs';
    if (variant === 'mini') return { w: 1, h: 1 };
    if (variant === 'standard') {
      return { w: Math.min(safeCols, isMobile ? 2 : 3), h: 3 };
    }
    return { w: Math.min(safeCols, isMobile ? 2 : 3), h: 4 };
  },
  resolveDisplayVariant({ layout }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    if (width >= 2 && height >= 4) return 'full';
    if (width >= 2 && height >= 3) return 'standard';
    if (width <= 1 && height <= 1) return 'mini';
    return 'compact';
  },
  resolvePixelDisplayVariant({ width, height }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if (safeWidth >= 270 && safeHeight >= 212) return 'full';
    if (safeWidth >= 220 && safeHeight >= 148) return 'standard';
    if ((safeWidth >= 150 && safeHeight >= 92) || (safeWidth >= 210 && safeHeight >= 72)) {
      return 'compact';
    }
    return 'mini';
  },
};
