/**
 * Where a lockout is named.
 *
 * It lives inside the Lights section editor, which is the surface the user
 * already opens to say what belongs in that section, rather than in a new
 * settings page nobody would find. The room-level row covers the common case
 * — one automation holding every light in a hallway — and a per-light row
 * overrides it.
 */
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { HaEntityStateMap } from '../../../types/ha';
import { getEntityFriendlyName } from '../entityLabelModel';
import { getRoomSectionEntityIds } from '../roomBucketsModel';
import type { RoomEntityBuckets } from '../roomsTypes';
import type { RoomLightLockouts } from '../useRoomLightLockouts';
import { LockoutBindingRow } from './LockoutBindingRow';

export function LightLockoutEditor({
  sectionId,
  isSelectionMode,
  activeRoomAreaId,
  buckets,
  lockouts,
  haStates,
}: {
  // The section the editor shows, if any.
  sectionId: string | undefined;
  isSelectionMode: boolean;
  activeRoomAreaId: string | null;
  // Every entity of the room, hidden ones included.
  buckets: RoomEntityBuckets;
  lockouts: RoomLightLockouts;
  haStates: HaEntityStateMap;
}) {
  const rt = useRoomsTranslations();
  if (sectionId !== 'lights') return null;
  if (isSelectionMode || !activeRoomAreaId) return null;

  const lightEntityIds = getRoomSectionEntityIds('lights', buckets);
  if (lightEntityIds.length === 0) return null;

  const {
    lightLockoutConfig,
    lightLockoutSaveState,
    setLightLockoutBinding,
    setRoomLockoutBinding,
    lockoutHoldCandidateIds,
    lockoutTimerCandidateIds,
  } = lockouts;
  const roomBinding = lightLockoutConfig.byRoom[activeRoomAreaId];

  return (
    <section className="cx-rooms-form" aria-labelledby="rooms-lockout-title">
      <h3 id="rooms-lockout-title" className="cx-rooms-subheading">{rt('lockoutTitle')}</h3>
      <p className="cx-rooms-hint">{rt('lockoutDescription')}</p>
      {lightLockoutSaveState === 'error' ? <p className="cx-rooms-error">{rt('lockoutSaveFailed')}</p> : null}
      {lightLockoutSaveState === 'readonly' ? <p className="cx-rooms-hint">{rt('lockoutReadOnly')}</p> : null}
      <LockoutBindingRow
        key="room"
        title={rt('lockoutRoomScope')}
        referenceEntityId={lightEntityIds[0] ?? activeRoomAreaId}
        binding={roomBinding}
        inheritedFromRoom={false}
        holdCandidateIds={lockoutHoldCandidateIds}
        timerCandidateIds={lockoutTimerCandidateIds}
        haStates={haStates}
        commit={(next) => void setRoomLockoutBinding(activeRoomAreaId, next)}
      />
      {lightEntityIds.map((entityId) => {
        const perLight = lightLockoutConfig.byLight[entityId];
        return (
          <LockoutBindingRow
            key={entityId}
            title={getEntityFriendlyName(entityId, haStates[entityId])}
            referenceEntityId={entityId}
            binding={perLight ?? roomBinding}
            inheritedFromRoom={!perLight && Boolean(roomBinding?.holdEntityId)}
            holdCandidateIds={lockoutHoldCandidateIds}
            timerCandidateIds={lockoutTimerCandidateIds}
            haStates={haStates}
            commit={(next) => void setLightLockoutBinding(entityId, next)}
          />
        );
      })}
      {/* The ordering is a sorting aid, never a decision: nothing here is
          pre-selected on the strength of a name. */}
      <p className="cx-rooms-hint">{rt('lockoutSuggested')}</p>
    </section>
  );
}
