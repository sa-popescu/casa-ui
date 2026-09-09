import React, { useEffect, useMemo } from 'react';
import { useObservedElementSize } from '../../hooks/useObservedElementSize';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState } from '../../types/ha';
import type { GridEngineBreakpoint } from '../dashboard/dashboardBreakpointConfig';
import { FanCardView } from './FanCardView';
import { buildFanCardModel } from './fanCardModel';
import {
  resolveFanPixelDisplayVariant,
  resolveWidgetDisplayVariant,
  type WidgetDisplayMetrics,
  type WidgetDisplayVariant,
} from './widgetDisplayVariant';
import { useI18n } from '../../i18n/I18nProvider';

type FanCardProps = {
  widget: Widget;
  isSelected: boolean;
  isEditMode: boolean;
  onClick: () => void;
  liveEntity?: MockEntityState;
  isConnectionDown?: boolean;
  gridBreakpoint?: GridEngineBreakpoint;
  displayVariant?: WidgetDisplayVariant;
  onDisplayMetricsChange?: (metrics: WidgetDisplayMetrics) => void;
  onToggle?: () => void;
  onSpeedChange?: (speed: number) => void;
  onPresetModeChange?: (presetMode: string) => void;
};

export function FanCard({
  widget,
  isSelected,
  isEditMode,
  onClick,
  liveEntity,
  isConnectionDown = false,
  gridBreakpoint,
  displayVariant,
  onDisplayMetricsChange,
  onToggle,
  onSpeedChange,
  onPresetModeChange,
}: FanCardProps) {
  const { locale } = useI18n();
  const fallbackVariant = displayVariant ?? resolveWidgetDisplayVariant({
    kind: 'fan',
    breakpoint: gridBreakpoint,
    layout: widget.layout,
    parentSectionId: widget.parentSectionId,
  });
  const { ref: cardRef, size: observedSize } = useObservedElementSize<HTMLDivElement>(widget.id);
  const measuredSize = observedSize?.identity === widget.id ? observedSize : null;
  const layoutVariant = measuredSize
    ? resolveFanPixelDisplayVariant({ width: measuredSize.width, height: measuredSize.height })
    : fallbackVariant;
  const model = useMemo(
    () => buildFanCardModel({ widget, liveEntity, locale }),
    [liveEntity, locale, widget],
  );

  useEffect(() => {
    if (!measuredSize || !onDisplayMetricsChange) {
      return;
    }
    onDisplayMetricsChange({
      widgetId: widget.id,
      width: measuredSize.width,
      height: measuredSize.height,
      variant: layoutVariant,
    });
  }, [layoutVariant, measuredSize, onDisplayMetricsChange, widget.id]);

  return (
    <FanCardView
      model={model}
      layoutVariant={layoutVariant}
      isSelected={isSelected}
      isEditMode={isEditMode}
      isConnectionDown={isConnectionDown}
      rootRef={cardRef}
      onOpen={onClick}
      onToggle={onToggle}
      onSpeedChange={onSpeedChange}
      onPresetModeChange={onPresetModeChange}
    />
  );
}
