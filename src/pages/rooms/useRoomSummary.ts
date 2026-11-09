// What the header says about the room at a glance, and what a phone puts
// first: its players (the ones playing first), the temperature and humidity
// line, the status chips and whether something needs attention.
import React from 'react';
import type { RoomAmbientSensors } from '../../compact/rooms/RoomDevicePanels';
import type { HaArea } from '../../hooks/useHaLiveConnection';
import type { RoomsTranslator } from '../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../types/ha';
import { isMediaEntityPlaying } from './entityStateModel';
import {
  buildRoomStatusChips,
  formatRoomAmbientSubtitle,
  hasRoomSecurityAlert,
  sortPlayingFirst,
} from './roomSummaryModel';
import type { RoomEntityBuckets } from './roomsTypes';

type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

export function useRoomSummary({
  visibleActiveBuckets,
  haStates,
  roomAmbientSensors,
  roomPanelEntityIds,
  activeRoomArea,
  formatNumber,
  rt,
}: {
  visibleActiveBuckets: RoomEntityBuckets;
  haStates: HaEntityStateMap;
  roomAmbientSensors: RoomAmbientSensors;
  roomPanelEntityIds: string[];
  activeRoomArea: HaArea | null;
  formatNumber: FormatNumber;
  rt: RoomsTranslator;
}) {
  const mediaEntityIds = React.useMemo(
    () => sortPlayingFirst(visibleActiveBuckets.medias, haStates),
    [haStates, visibleActiveBuckets.medias],
  );
  const isAnyMediaActive = React.useMemo(
    () => mediaEntityIds.some((entityId) => isMediaEntityPlaying(haStates[entityId])),
    [haStates, mediaEntityIds],
  );

  const formatTemperature = React.useCallback(
    (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}°`,
    [formatNumber],
  );

  const roomAmbientSubtitle = React.useMemo(
    () =>
      formatRoomAmbientSubtitle({
        ambient: roomAmbientSensors,
        area: activeRoomArea,
        panelEntityIds: roomPanelEntityIds,
        haStates,
        formatNumber,
        formatTemperature,
        rt,
      }),
    [activeRoomArea, formatNumber, formatTemperature, haStates, roomAmbientSensors, roomPanelEntityIds, rt],
  );

  const isSecurityAlert = React.useMemo(
    () =>
      hasRoomSecurityAlert(
        {
          locks: visibleActiveBuckets.locks,
          covers: visibleActiveBuckets.covers,
          sensors: visibleActiveBuckets.sensors,
        },
        haStates,
      ),
    [haStates, visibleActiveBuckets.covers, visibleActiveBuckets.locks, visibleActiveBuckets.sensors],
  );

  // What the header says about the room at a glance. Facts, not controls: the
  // tiles below are what switches things.
  const roomStatusChips = React.useMemo(
    () =>
      buildRoomStatusChips({
        climateEntityIds: visibleActiveBuckets.climates,
        lightEntityIds: visibleActiveBuckets.lights,
        haStates,
        isAnyMediaActive,
        formatTemperature,
        rt,
      }),
    [formatTemperature, haStates, isAnyMediaActive, rt, visibleActiveBuckets.climates, visibleActiveBuckets.lights],
  );

  return {
    mediaEntityIds,
    isAnyMediaActive,
    roomAmbientSubtitle,
    isSecurityAlert,
    roomStatusChips,
  };
}

export type RoomSummary = ReturnType<typeof useRoomSummary>;
