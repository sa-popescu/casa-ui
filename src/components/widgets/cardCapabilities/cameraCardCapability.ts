// What the camera card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

export const CAMERA_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'camera',
  skeleton: 'camera',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.camera.mini' },
    { id: 'standard', previewVariant: 'standard', label: 'Standard', descriptionKey: 'builder.variant.camera.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.camera.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 4, h: 3 },
    xl: { w: 4, h: 3 },
    lg: { w: 4, h: 3 },
    md: { w: 4, h: 3 },
    sm: { w: 1, h: 3 },
    xs: { w: 2, h: 2 },
  },
  resolveVariantTarget(variant, { cols, breakpoint, isInsideStack }) {
    const safeCols = Math.max(1, Math.round(cols));
    const isMobile = breakpoint === 'sm' || breakpoint === 'xs';
    if (variant === 'mini') return { w: 1, h: 1 };
    if (variant === 'standard') {
      return { w: Math.min(safeCols, isMobile ? 2 : 3), h: 3 };
    }
    if (!isInsideStack && !isMobile && safeCols >= 4) return { w: 4, h: 4 };
    return { w: Math.min(safeCols, isMobile ? 2 : 3), h: 4 };
  },
  resolveDisplayVariant({ layout, isInsideStack }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    if (
      (width >= 4 && height >= 4) ||
      (width >= 5 && height >= 3 && !isInsideStack)
    ) {
      return 'full';
    }
    if (width >= 3 && height >= 3) return 'standard';
    if (width <= 1 && height <= 1) return 'mini';
    return 'compact';
  },
  resolvePixelDisplayVariant({ width, height }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if (
      (safeWidth >= 360 && safeHeight >= 230) ||
      (safeWidth >= 300 && safeHeight >= 280)
    ) {
      return 'full';
    }
    if (safeWidth >= 260 && safeHeight >= 170) return 'standard';
    if (safeWidth >= 150 && safeHeight >= 108) return 'compact';
    return 'mini';
  },
};
