// What the light card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { ExpandableCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

export const LIGHT_CARD_CAPABILITY: ExpandableCardCapability = {
  kind: 'light',
  skeleton: 'light',
  supportsAutoExpand: true,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.light.mini' },
    { id: 'standard', previewVariant: 'compact', label: 'Standard', descriptionKey: 'builder.variant.light.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.light.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 2, hOff: 1, hOn: 2 },
    xl: { w: 2, hOff: 1, hOn: 2 },
    lg: { w: 2, hOff: 1, hOn: 2 },
    md: { w: 2, hOff: 1, hOn: 2 },
    sm: { w: 1, hOff: 1, hOn: 2 },
    xs: { w: 1, hOff: 1, hOn: 2 },
  },
  resolveVariantTarget(variant, { cols, isInsideStack }) {
    const safeCols = Math.max(1, Math.round(cols));
    if (variant === 'mini') return { w: 1, h: 1 };
    if (variant === 'standard') {
      return safeCols >= 2 ? { w: 2, h: 1 } : { w: 1, h: 2 };
    }
    return !isInsideStack && safeCols >= 3
      ? { w: 3, h: 2 }
      : { w: Math.min(safeCols, 2), h: 3 };
  },
  resolveDisplayVariant({ breakpoint, layout }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    const area = width * height;
    const isMobile = breakpoint === 'xs' || breakpoint === 'sm';

    if (width <= 1 && height <= 1) return 'mini';
    if (height <= 1 || width <= 1 || area <= 2) return 'compact';
    if (isMobile || area <= 4) return 'standard';
    return 'full';
  },
  resolvePixelDisplayVariant({ width, height }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if ((safeWidth >= 260 && safeHeight >= 104) || (safeWidth >= 176 && safeHeight >= 160)) {
      return 'full';
    }
    if (safeWidth >= 170 && safeHeight >= 104) return 'standard';
    if ((safeWidth >= 132 && safeHeight >= 44) || (safeWidth >= 88 && safeHeight >= 96)) {
      return 'compact';
    }
    return 'mini';
  },
};
