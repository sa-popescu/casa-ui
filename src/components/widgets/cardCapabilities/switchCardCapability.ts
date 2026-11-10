// What the switch card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';
import { LIGHT_CARD_CAPABILITY } from './lightCardCapability';

export const SWITCH_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'switch',
  skeleton: 'switch',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.switch.mini' },
    { id: 'standard', previewVariant: 'compact', label: 'Standard', descriptionKey: 'builder.variant.switch.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.switch.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 2, h: 1 },
    xl: { w: 2, h: 1 },
    lg: { w: 2, h: 1 },
    md: { w: 2, h: 1 },
    sm: { w: 2, h: 1 },
    xs: { w: 2, h: 1 },
  },
  resolveVariantTarget(variant, context) {
    return LIGHT_CARD_CAPABILITY.resolveVariantTarget(variant, context);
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
