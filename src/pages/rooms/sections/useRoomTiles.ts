// The room's devices as the compact tiles Home draws, and what a tile does
// when it is pressed: its icon goes through the host's command path, its body
// opens the device's detail, and an unlocked lock locks from its icon.
import React from 'react';
import type { TileActions } from '../../../compact/home/compactHomeTypes';
import type { HomeTile } from '../../../compact/home/homeViewModel';
import { describeTile, type TileConnection } from '../../../compact/home/tileModel';
import { buildRoomTileWidget, isRoomTileWide, resolveRoomTileKind } from '../../../compact/rooms/roomTileModel';
import { useI18n } from '../../../i18n/I18nProvider';
import { disambiguateEntityLabels } from '../../../services/roomReadings';
import type { Widget } from '../../../types/dashboardModels';
import type { HaEntityStateMap } from '../../../types/ha';
import { getEntityFriendlyName } from '../entityLabelModel';
import type { RoomsDashboardProps } from '../roomsTypes';

// What the host lets a tile do.
export type RoomTileCallbacks = Pick<
  RoomsDashboardProps,
  'onOpenEntity' | 'onToggleTile' | 'onClimateStep' | 'onLockTile' | 'onCallService'
>;

export function useRoomTiles({
  haConnected,
  isLoading,
  haStates,
  resolveLightLockoutLabel,
  onOpenEntity,
  onOpenCamera,
  onToggleTile,
  onClimateStep,
  onLockTile,
  onCallService,
}: {
  haConnected: boolean;
  isLoading: boolean;
  haStates: HaEntityStateMap;
  // What a held light adds to its status, or null.
  resolveLightLockoutLabel: (entityId: string) => string | null;
  // A camera tile opens the room's camera viewer.
  onOpenCamera: (entityId: string) => void;
} & RoomTileCallbacks) {
  const { formatNumber, t } = useI18n();
  const tileConnection: TileConnection = haConnected ? 'connected' : isLoading ? 'loading' : 'offline';
  const formatTileNumber = React.useCallback(
    (value: number, options?: Intl.NumberFormatOptions) => formatNumber(value, options),
    [formatNumber],
  );

  const buildRoomTiles = React.useCallback(
    (entityIds: readonly string[]): HomeTile[] => {
      // Several entities of one device share a long name; the tiles keep the
      // part that tells them apart rather than the same truncated beginning.
      const labelByEntityId = new Map(
        disambiguateEntityLabels(
          entityIds.map((entityId) => ({ entityId, name: getEntityFriendlyName(entityId, haStates[entityId]) })),
        ).map((entry) => [entry.entityId, entry.label]),
      );
      return entityIds.flatMap((entityId) => {
        const kind = resolveRoomTileKind(entityId);
        if (!kind) return [];
        const widget = buildRoomTileWidget(entityId, kind, labelByEntityId.get(entityId) ?? entityId);
        const presentation = describeTile(widget, haStates[entityId], t, formatTileNumber, tileConnection);
        const lockout = kind === 'light' ? resolveLightLockoutLabel(entityId) : null;
        return [
          {
            widget,
            presentation: lockout ? { ...presentation, status: `${presentation.status} · ${lockout}` } : presentation,
            wide: isRoomTileWide(kind) && !presentation.unavailable,
          },
        ];
      });
    },
    [formatTileNumber, haStates, resolveLightLockoutLabel, t, tileConnection],
  );

  const openRoomTile = (widget: Widget) => {
    // A camera's detail is the room's camera viewer; everything else opens the
    // app's device detail, which is where a lock asks for its code.
    if (widget.kind === 'camera') {
      onOpenCamera(widget.entityId);
      return;
    }
    onOpenEntity?.(widget.entityId);
  };

  const tileActions: TileActions = {
    // Without a command path from the host the icons stay what they show.
    connection: onToggleTile ? tileConnection : 'offline',
    onToggleTile: (widget) => onToggleTile?.(widget),
    onOpenTile: openRoomTile,
    onClimateStep: (widget, nextSetpoint) => onClimateStep?.(widget, nextSetpoint),
  };

  const lockFromTile = (widget: Widget) => {
    if (onLockTile) {
      onLockTile(widget);
      return;
    }
    void onCallService?.('lock', 'lock', { entity_id: widget.entityId });
  };

  // Locking is harmless, so an unlocked lock locks from its icon in one tap.
  // Unlocking, and any lock that wants a code, goes through its detail.
  const canLockFromTile = (tile: HomeTile) => {
    const entity = haStates[tile.widget.entityId];
    const state = `${entity?.state ?? ''}`.trim().toLowerCase();
    return (
      tileConnection === 'connected' &&
      Boolean(onLockTile || onCallService) &&
      !tile.presentation.unavailable &&
      !tile.presentation.command &&
      (state === 'unlocked' || state === 'open') &&
      !entity?.rawAttributes?.code_format
    );
  };

  return { buildRoomTiles, tileActions, openRoomTile, lockFromTile, canLockFromTile };
}

export type RoomTileControls = Omit<ReturnType<typeof useRoomTiles>, 'buildRoomTiles'>;
