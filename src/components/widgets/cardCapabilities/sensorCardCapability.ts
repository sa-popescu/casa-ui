// What the sensor card can be: its sizes, its default spans, and which
// display variant a given footprint gets, with hysteresis on pixel sizes.

import type { WidgetDisplayVariant } from '../widgetDisplayVariant';
import type { StaticCardCapability } from './cardCapabilityTypes';
import { toGridUnits } from './gridUnits';

const SENSOR_PIXEL_VARIANT_RANK: Record<WidgetDisplayVariant, number> = {
  mini: 0,
  compact: 1,
  standard: 2,
  full: 3,
};

const SENSOR_PIXEL_HYSTERESIS_WIDTH = 8;
const SENSOR_PIXEL_HYSTERESIS_HEIGHT = 4;

function fitsSensorPixelVariant(
  variant: WidgetDisplayVariant,
  width: number,
  height: number,
  direction: -1 | 0 | 1 = 0,
) {
  const widthMargin = SENSOR_PIXEL_HYSTERESIS_WIDTH * direction;
  const heightMargin = SENSOR_PIXEL_HYSTERESIS_HEIGHT * direction;

  if (variant === 'mini') return true;
  if (variant === 'compact') {
    return (
      (width >= 132 + widthMargin && height >= 44 + heightMargin) ||
      (width >= 88 + widthMargin && height >= 96 + heightMargin)
    );
  }
  if (variant === 'standard') {
    return width >= 170 + widthMargin && height >= 104 + heightMargin;
  }
  return (
    (width >= 260 + widthMargin && height >= 104 + heightMargin) ||
    (width >= 176 + widthMargin && height >= 160 + heightMargin)
  );
}

function resolveSensorPixelVariantWithoutHysteresis(width: number, height: number): WidgetDisplayVariant {
  if (fitsSensorPixelVariant('full', width, height)) return 'full';
  if (fitsSensorPixelVariant('standard', width, height)) return 'standard';
  if (fitsSensorPixelVariant('compact', width, height)) return 'compact';
  return 'mini';
}

export const SENSOR_CARD_CAPABILITY: StaticCardCapability = {
  kind: 'sensor',
  skeleton: 'sensor',
  supportsAutoExpand: false,
  variants: [
    { id: 'mini', previewVariant: 'mini', label: 'Mini', descriptionKey: 'builder.variant.sensor.mini' },
    { id: 'standard', previewVariant: 'standard', label: 'Standard', descriptionKey: 'builder.variant.sensor.standard' },
    { id: 'expanded', previewVariant: 'full', label: 'Expanded', descriptionKey: 'builder.variant.sensor.expanded' },
  ],
  defaultSpans: {
    '2xl': { w: 2, h: 3 },
    xl: { w: 2, h: 3 },
    lg: { w: 2, h: 2 },
    md: { w: 2, h: 3 },
    sm: { w: 1, h: 2 },
    xs: { w: 1, h: 1 },
  },
  resolveVariantTarget(variant, { cols, isInsideStack }) {
    const safeCols = Math.max(1, Math.round(cols));
    if (variant === 'mini') return { w: 1, h: 1 };
    if (variant === 'standard') return { w: Math.min(safeCols, 2), h: 2 };
    if (!isInsideStack && safeCols >= 3) return { w: 3, h: 2 };
    return { w: Math.min(safeCols, 2), h: 3 };
  },
  resolveDisplayVariant({ breakpoint, layout, isInsideStack }) {
    const width = toGridUnits(layout.w);
    const height = toGridUnits(layout.h);
    const area = width * height;
    const isMobile = breakpoint === 'xs' || breakpoint === 'sm';

    if (width <= 1 && height <= 1) return 'mini';
    if (height <= 1 || width <= 1 || area <= 2) return 'compact';
    if (width >= 2 && height >= 3 && !isMobile) return 'full';
    if (width >= 3 && height >= 2 && !isInsideStack) return 'full';
    return 'standard';
  },
  resolvePixelDisplayVariant({ width, height, previousVariant }) {
    const safeWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const safeHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    const nextVariant = resolveSensorPixelVariantWithoutHysteresis(safeWidth, safeHeight);

    if (!previousVariant || nextVariant === previousVariant) return nextVariant;

    const isPromotion =
      SENSOR_PIXEL_VARIANT_RANK[nextVariant] > SENSOR_PIXEL_VARIANT_RANK[previousVariant];
    if (isPromotion) {
      return fitsSensorPixelVariant(nextVariant, safeWidth, safeHeight, 1)
        ? nextVariant
        : previousVariant;
    }

    return fitsSensorPixelVariant(previousVariant, safeWidth, safeHeight, -1)
      ? previousVariant
      : nextVariant;
  },
};
