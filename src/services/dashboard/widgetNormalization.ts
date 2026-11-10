// A stored card as the board can draw it: its layout held to the minimum size
// of its kind, and fields that are no longer stored dropped.
import type { DashboardSection, Widget } from '../../types/dashboardModels';
import { ROOT_CANVAS_COLS } from '../../types/dashboardModels';
import { normalizeSensorDisplayPrecision } from '../../utils/sensorValue';
import { normalizeLayout } from './gridItemModel';

export function normalizeWidget(widget: Widget, index: number, isRootWidget: boolean, parentSection?: DashboardSection): Widget {
  const minWidth =
    widget.kind === 'light'
      ? parentSection?.kind === 'stack-vertical'
        ? 1
        : 2
      : widget.kind === 'climate'
      ? parentSection?.kind === 'stack-vertical'
        ? 1
        : 2
      : widget.kind === 'switch'
        ? 2
      : widget.kind === 'vacuum'
        ? 2
      : widget.kind === 'media'
        ? 3
      : widget.kind === 'members'
        ? 2
        : 1;
  const minHeight =
    widget.kind === 'light'
      ? widget.isOn
        ? 2
        : 1
      : widget.kind === 'climate'
        ? 3
        : widget.kind === 'camera'
          ? 3
          : widget.kind === 'media'
            ? 3
            : widget.kind === 'vacuum'
              ? 3
              : widget.kind === 'cover'
                ? 1
                : widget.kind === 'members'
                  ? 2
              : 1;
  const fallback = {
    i: widget.id,
    x: 0,
    y: index,
    w: minWidth,
    h: minHeight,
  };
  const normalizedLayout = normalizeLayout(widget.id, widget.layout, fallback, isRootWidget ? ROOT_CANVAS_COLS : undefined);
  const targetWidth = isRootWidget
    ? Math.min(ROOT_CANVAS_COLS, Math.max(minWidth, Math.round(normalizedLayout.w)))
    : Math.max(minWidth, Math.round(normalizedLayout.w));
  const targetHeight =
    widget.kind === 'light'
      ? minHeight
      : Math.max(minHeight, Math.round(normalizedLayout.h));
  const maxX = isRootWidget ? Math.max(0, ROOT_CANVAS_COLS - targetWidth) : Number.POSITIVE_INFINITY;
  // `dataSource` was written by the removed Demo mode. Drop it on load so an
  // upgraded install keeps no trace of the old mock authority.
  const {
    sensorDisplayPrecision: _storedSensorDisplayPrecision,
    ...widgetWithoutSensorDisplayPrecision
  } = widget as Widget & { dataSource?: unknown };
  delete (widgetWithoutSensorDisplayPrecision as { dataSource?: unknown }).dataSource;
  const sensorDisplayPrecision =
    widget.kind === 'sensor'
      ? normalizeSensorDisplayPrecision(widget.sensorDisplayPrecision)
      : undefined;

  return {
    ...widgetWithoutSensorDisplayPrecision,
    ...(sensorDisplayPrecision !== undefined ? { sensorDisplayPrecision } : null),
    layout: {
      ...normalizedLayout,
      x: Math.min(normalizedLayout.x, maxX),
      w: targetWidth,
      h: targetHeight,
    },
  };
}
