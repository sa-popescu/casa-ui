// Where each card of a generated room sits inside its section.
import type { GridItem } from '../../types/dashboardModels';

type PackedLayout = { layouts: Map<string, GridItem>; rows: number };

/**
 * First-fit packing across the section width, in the order the cards were
 * chosen. The stack container re-measures itself on mount, so this only has to
 * be sane, not final.
 */
export function packCards(
  cards: Array<{ id: string; w: number; h: number }>,
  cols: number,
): PackedLayout {
  const placed: GridItem[] = [];
  const layouts = new Map<string, GridItem>();
  const intersects = (a: GridItem, b: GridItem) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  for (const card of cards) {
    const w = Math.max(1, Math.min(cols, card.w));
    const h = Math.max(1, card.h);
    let position: { x: number; y: number } | null = null;
    const limit = placed.reduce((max, item) => Math.max(max, item.y + item.h), 0) + h;
    for (let y = 0; y <= limit && !position; y += 1) {
      for (let x = 0; x <= cols - w; x += 1) {
        const candidate: GridItem = { i: card.id, x, y, w, h };
        if (!placed.some((item) => intersects(candidate, item))) {
          position = { x, y };
          break;
        }
      }
    }
    const resolved = position ?? { x: 0, y: limit };
    const layout: GridItem = { i: card.id, x: resolved.x, y: resolved.y, w, h };
    placed.push(layout);
    layouts.set(card.id, layout);
  }

  return {
    layouts,
    rows: placed.reduce((max, item) => Math.max(max, item.y + item.h), 0),
  };
}
