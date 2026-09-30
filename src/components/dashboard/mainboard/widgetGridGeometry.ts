import type { GridItem } from '../../../types/dashboardModels';

/**
 * Plain geometry of the saved layout grid: overlap, free slots, and moving
 * items up or down without overlapping. The saved layout still carries grid
 * positions, and the compact Home orders tiles by them.
 */

type Box = Pick<GridItem, 'x' | 'y' | 'w' | 'h'>;

export function sameLayout(a: GridItem, b: GridItem) {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

export function intersects(a: Box, b: Box) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function findFirstFreePosition(occupied: Box[], cols: number, width: number, height: number) {
  const w = Math.min(Math.max(1, width), cols);
  const h = Math.max(1, height);
  const maxBottom = occupied.reduce((max, item) => Math.max(max, item.y + item.h), 0);
  const searchLimit = maxBottom + 40;

  for (let y = 0; y <= searchLimit; y += 1) {
    for (let x = 0; x <= cols - w; x += 1) {
      const candidate = { x, y, w, h };
      const hasCollision = occupied.some((item) => intersects(candidate, item));
      if (!hasCollision) {
        return { x, y };
      }
    }
  }

  return { x: 0, y: maxBottom };
}

export function compactLayoutsUp(layouts: GridItem[], cols: number): GridItem[] {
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
    // A fixed locale: the layout order must not depend on the device's language.
    return first.i.localeCompare(second.i, 'en');
  });

  ordered.forEach((item) => {
    const safeW = Math.min(cols, Math.max(1, Math.round(item.w)));
    const safeX = Math.min(Math.max(0, Math.round(item.x)), Math.max(0, cols - safeW));
    let safeY = Math.max(0, Math.round(item.y));
    const safeH = Math.max(1, Math.round(item.h));

    while (safeY > 0) {
      const candidate = { x: safeX, y: safeY - 1, w: safeW, h: safeH };
      if (placed.some((layout) => intersects(candidate, layout))) {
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

export function pushLayoutsDownFromAnchor(layouts: GridItem[], anchorId: string, cols: number): GridItem[] {
  const safeCols = Math.max(1, Math.round(cols));
  const normalizeForCols = (item: GridItem): GridItem => {
    const safeW = Math.min(safeCols, Math.max(1, Math.round(item.w)));
    return {
      i: item.i,
      x: Math.min(Math.max(0, Math.round(item.x)), Math.max(0, safeCols - safeW)),
      y: Math.max(0, Math.round(item.y)),
      w: safeW,
      h: Math.max(1, Math.round(item.h)),
    };
  };
  const anchor = layouts.find((item) => item.i === anchorId);
  if (!anchor) {
    return layouts;
  }

  const anchorLayout = normalizeForCols(anchor);
  const placed: GridItem[] = [anchorLayout];
  const ordered = layouts
    .filter((item) => item.i !== anchorId)
    .map(normalizeForCols)
    .sort((first, second) => {
      if (first.y !== second.y) {
        return first.y - second.y;
      }
      if (first.x !== second.x) {
        return first.x - second.x;
      }
      // A fixed locale: the layout order must not depend on the device's language.
      return first.i.localeCompare(second.i, 'en');
    });

  ordered.forEach((item) => {
    let candidate: GridItem = { ...item };
    let collision = placed.find((layout) => intersects(candidate, layout));
    while (collision) {
      candidate = {
        ...candidate,
        y: Math.max(candidate.y + 1, collision.y + collision.h),
      };
      collision = placed.find((layout) => intersects(candidate, layout));
    }
    placed.push(candidate);
  });

  const placedById = new Map(placed.map((layout) => [layout.i, layout]));
  return layouts.map((item) => placedById.get(item.i) ?? item);
}
