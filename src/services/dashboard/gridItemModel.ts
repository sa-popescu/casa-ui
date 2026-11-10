// Grid items of a stored layout: reading one safely, clamping it to the
// canvas, and packing a set of them upwards without overlaps.
import type { GridItem } from '../../types/dashboardModels';

export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function normalizeLayout(
  id: string,
  layout: GridItem | undefined,
  fallback: GridItem,
  maxCols?: number,
) {
  const source = layout && isNumber(layout.x) && isNumber(layout.y) && isNumber(layout.w) && isNumber(layout.h) ? layout : fallback;
  const safeW = maxCols === undefined ? Math.max(1, Math.round(source.w)) : Math.min(maxCols, Math.max(1, Math.round(source.w)));
  const maxX = maxCols === undefined ? Number.POSITIVE_INFINITY : Math.max(0, maxCols - safeW);
  return {
    i: id,
    x: Math.min(Math.max(0, Math.round(source.x)), maxX),
    y: Math.max(0, Math.round(source.y)),
    w: safeW,
    h: Math.max(1, Math.round(source.h)),
  };
}

export function normalizeStoredGridItems(raw: unknown, maxCols?: number): GridItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const normalized: GridItem[] = [];
  raw.forEach((item) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const source = item as Partial<GridItem>;
    if (typeof source.i !== 'string' || source.i.trim().length === 0 || seen.has(source.i)) {
      return;
    }
    const fallback: GridItem = { i: source.i, x: 0, y: normalized.length, w: 1, h: 1 };
    normalized.push(normalizeLayout(source.i, source as GridItem, fallback, maxCols));
    seen.add(source.i);
  });
  return normalized;
}

function intersects(
  first: Pick<GridItem, 'x' | 'y' | 'w' | 'h'>,
  second: Pick<GridItem, 'x' | 'y' | 'w' | 'h'>,
) {
  return (
    first.x < second.x + second.w &&
    first.x + first.w > second.x &&
    first.y < second.y + second.h &&
    first.y + first.h > second.y
  );
}

export function compactLayoutsUp(layouts: GridItem[], cols: number): GridItem[] {
  const safeCols = Math.max(1, Math.round(cols));
  const placed: GridItem[] = [];
  const ordered = [...layouts].sort((first, second) => {
    const firstY = Math.max(0, Math.round(first.y));
    const secondY = Math.max(0, Math.round(second.y));
    if (firstY !== secondY) {
      return firstY - secondY;
    }
    const firstX = Math.max(0, Math.round(first.x));
    const secondX = Math.max(0, Math.round(second.x));
    if (firstX !== secondX) {
      return firstX - secondX;
    }
    // Card ids are identifiers, not copy: a fixed locale keeps the tie-break the
    // same on every device whatever language it shows. English and the Italian
    // this used to name share the root collation, so the order is unchanged.
    return first.i.localeCompare(second.i, 'en');
  });

  ordered.forEach((item) => {
    const safeW = Math.min(safeCols, Math.max(1, Math.round(item.w)));
    const safeH = Math.max(1, Math.round(item.h));
    const safeX = Math.min(Math.max(0, Math.round(item.x)), Math.max(0, safeCols - safeW));
    let safeY = Math.max(0, Math.round(item.y));

    while (safeY > 0) {
      const candidate = { x: safeX, y: safeY - 1, w: safeW, h: safeH };
      if (placed.some((existing) => intersects(candidate, existing))) {
        break;
      }
      safeY -= 1;
    }

    placed.push({
      i: item.i,
      x: safeX,
      y: safeY,
      w: safeW,
      h: safeH,
    });
  });

  return placed;
}
