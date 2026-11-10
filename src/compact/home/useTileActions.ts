// The actions Home hands to its tiles, kept stable so the tiles' memo holds.
import { useMemo, type RefObject } from 'react';
import type { CompactHomeProps, TileActions } from './compactHomeTypes';
import type { TileConnection } from './tileModel';

// The board's handlers are new functions on each of its renders; the tiles
// get stable ones that call the latest, so their memo holds.
export function useTileActions(latestPropsRef: RefObject<CompactHomeProps>, connection: TileConnection) {
  return useMemo<TileActions>(
    () => ({
      connection,
      onToggleTile: (widget) => latestPropsRef.current.onToggleTile(widget),
      onOpenTile: (widget) => latestPropsRef.current.onOpenTile(widget),
      onClimateStep: (widget, next) => latestPropsRef.current.onClimateStep(widget, next),
    }),
    [connection, latestPropsRef],
  );
}
