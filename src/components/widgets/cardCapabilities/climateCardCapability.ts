// What the climate card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

export const CLIMATE_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'climate',
  skeleton: 'climate',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'compact', label: 'Mini', descriptionKey: 'builder.variant.climate.mini' },
    { id: 'standard', previewVariant: 'standard', label: 'Standard', descriptionKey: 'builder.variant.climate.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.climate.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 3, h: 3 },
    xl: { w: 3, h: 3 },
    lg: { w: 3, h: 3 },
    md: { w: 3, h: 3 },
    sm: { w: 2, h: 3 },
    xs: { w: 2, h: 3 },
  },
  resolveVariantTarget(variant, { cols, breakpoint }) {
    const safeCols = Math.max(1, Math.round(cols));
    const isMobile = breakpoint === 'sm' || breakpoint === 'xs';
    const targetWidth = isMobile ? 2 : 3;
    if (variant === 'mini') {
      return { w: Math.min(safeCols, 2), h: 2 };
    }
    if (variant === 'standard') {
      return { w: Math.min(safeCols, targetWidth), h: 3 };
    }
    return { w: Math.min(safeCols, targetWidth), h: 4 };
  },
  resolveDisplayVariant({ layout }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    if (width >= 2 && height >= 4) return 'full';
    if (width >= 2 && height >= 3) return 'standard';
    return 'compact';
  },
  resolvePixelDisplayVariant({ width, height }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if (safeWidth >= 260 && safeHeight >= 212) return 'full';
    if (safeWidth >= 200 && safeHeight >= 148) return 'standard';
    return 'compact';
  },
};
