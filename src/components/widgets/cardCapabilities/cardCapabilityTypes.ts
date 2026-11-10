// The shapes every card capability shares: breakpoints, layout variants,
// spans, and the three resolvers a capability must provide.

import type { TranslationKey } from '../../../i18n/translations';
import type { GridItem, WidgetKind } from '../../../types/dashboardModels';
import type { WidgetDisplayVariant } from '../widgetDisplayVariant';

export type CardCapabilityBreakpoint = '2xl' | 'xl' | 'lg' | 'md' | 'sm' | 'xs';
export type CardLayoutVariant = 'mini' | 'standard' | 'expanded';

export type CardVariantOption = {
  id: CardLayoutVariant;
  previewVariant: WidgetDisplayVariant;
  label: string;
  descriptionKey: TranslationKey;
};

export type CardVariantTargetContext = {
  cols: number;
  breakpoint: CardCapabilityBreakpoint;
  isInsideStack: boolean;
};

export type CardDisplayVariantContext = {
  breakpoint?: CardCapabilityBreakpoint;
  layout: Pick<GridItem, 'w' | 'h'>;
  isInsideStack: boolean;
};

export type CardPixelVariantContext = {
  width: number;
  height: number;
  previousVariant?: WidgetDisplayVariant;
};

export type CardStaticSpan = {
  w: number;
  h: number;
};

export type CardExpandableSpan = {
  w: number;
  hOff: number;
  hOn: number;
  autoExpand?: boolean;
};

type CardCapabilityBase = {
  kind: WidgetKind;
  variants: readonly CardVariantOption[];
  skeleton: WidgetKind;
  supportsAutoExpand: boolean;
  resolveVariantTarget: (
    variant: CardLayoutVariant,
    context: CardVariantTargetContext,
  ) => CardStaticSpan;
  resolveDisplayVariant: (context: CardDisplayVariantContext) => WidgetDisplayVariant;
  resolvePixelDisplayVariant: (context: CardPixelVariantContext) => WidgetDisplayVariant;
};

export type StaticCardCapability = CardCapabilityBase & {
  supportsAutoExpand: false;
  defaultSpans: Readonly<Record<CardCapabilityBreakpoint, CardStaticSpan>>;
};

export type ExpandableCardCapability = CardCapabilityBase & {
  supportsAutoExpand: true;
  defaultSpans: Readonly<Record<CardCapabilityBreakpoint, CardExpandableSpan>>;
};

export type CardCapability = StaticCardCapability | ExpandableCardCapability;
