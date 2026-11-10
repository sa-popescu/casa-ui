// What the alarm card can be: its sizes, its default spans, and which
// display variant a given footprint gets.

import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';
import { CLIMATE_CARD_CAPABILITY } from './climateCardCapability';

export const ALARM_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'alarm',
  skeleton: 'alarm',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'compact', label: 'Mini', descriptionKey: 'builder.variant.alarm.mini' },
    { id: 'standard', previewVariant: 'standard', label: 'Standard', descriptionKey: 'builder.variant.alarm.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.alarm.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 3, h: 3 },
    xl: { w: 3, h: 3 },
    lg: { w: 3, h: 3 },
    md: { w: 3, h: 3 },
    sm: { w: 2, h: 3 },
    xs: { w: 2, h: 3 },
  },
  resolveVariantTarget(variant, context) {
    return CLIMATE_CARD_CAPABILITY.resolveVariantTarget(variant, context);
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
