// The room manager's form: a new Home Assistant area, or the room picked for
// editing, with the area's details behind a disclosure.
import { ChevronRight, CirclePlus, Save, X } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { HaFloorEntry } from '../haRegistryModel';
import { ROOM_FORM_INPUT_CLASS } from '../roomFormClasses';
import { AreaDetailsFields } from './AreaDetailsFields';
import type { RoomManager } from './useRoomManager';

export function RoomForm({
  manager,
  floors,
  isLoadingAreaMetadata,
}: {
  manager: RoomManager;
  floors: HaFloorEntry[];
  isLoadingAreaMetadata: boolean;
}) {
  const rt = useRoomsTranslations();
  const { editingRoom, canUseHaAreaForm, roomCreateError, isAreaCreateDetailsOpen } = manager;
  const isEditingRoom = editingRoom !== null;
  const isEditingHaRoom = editingRoom?.source === 'ha';
  const isRoomFormBusy = editingRoom?.source === 'ha'
    ? manager.areaActionById[editingRoom.id] === 'saving'
    : manager.isCreatingRoom;
  // Offline, nothing new can be made; renaming or deleting a room this browser
  // already keeps still works.
  const isRoomFormDisabled = !isEditingRoom && !canUseHaAreaForm;
  const showAreaDetailsControl = canUseHaAreaForm && (!isEditingRoom || isEditingHaRoom);
  const roomFormTitle = isEditingRoom ? rt('editRoom') : rt('newRoom');
  const roomFormBadge = isEditingRoom && !isEditingHaRoom ? rt('local') : rt('areaHa');
  const roomFormPrimaryLabel = isEditingRoom
    ? isRoomFormBusy
      ? rt('saving')
      : rt('save')
    : isRoomFormBusy
      ? rt('creating')
      : rt('create');

  return (
    <form
      className="cx-rooms-form"
      aria-labelledby="rooms-room-form-title"
      onSubmit={(event) => {
        event.preventDefault();
        void manager.submitRoomForm();
      }}
    >
      <div className="cx-rooms-form__head">
        <h3 id="rooms-room-form-title" className="cx-rooms-subheading">{roomFormTitle}</h3>
        <span className="cx-rooms-badge">{roomFormBadge}</span>
      </div>
      <label className="cx-rooms-field">
        {rt('roomName')}
        <input
          value={manager.newRoomName}
          onChange={(event) => {
            manager.setNewRoomName(event.target.value);
            manager.setRoomCreateError(null);
          }}
          placeholder={rt('roomExample')}
          className={ROOM_FORM_INPUT_CLASS}
          disabled={isRoomFormDisabled}
        />
      </label>
      {showAreaDetailsControl ? (
        <>
          <button
            type="button"
            className="cx-rooms-disclosure"
            onClick={() => manager.setIsAreaCreateDetailsOpen((current) => !current)}
            aria-expanded={isAreaCreateDetailsOpen}
          >
            <ChevronRight size={16} aria-hidden="true" />
            {rt('areaDetails')}
          </button>
          {isAreaCreateDetailsOpen ? (
            <AreaDetailsFields draft={manager.areaCreationDraft} setDraft={manager.setAreaCreationDraft} floors={floors} />
          ) : null}
        </>
      ) : null}
      {roomCreateError ? (
        <p className="cx-rooms-error" role="alert">{roomCreateError}</p>
      ) : (
        <p className="cx-rooms-hint">
          {isEditingRoom
            ? isEditingHaRoom
              ? rt('currentHaArea')
              : rt('browserEditStorage')
            : !canUseHaAreaForm
              ? rt('addRoomOffline')
              : isLoadingAreaMetadata
                ? rt('loadingFloors')
                : rt('roomSavedToHa')}
        </p>
      )}
      <div className="cx-rooms-actions">
        <button type="submit" className="cx-primary-button" disabled={isRoomFormBusy || isRoomFormDisabled}>
          {isEditingRoom ? <Save size={16} aria-hidden="true" /> : <CirclePlus size={16} aria-hidden="true" />}
          {roomFormPrimaryLabel}
        </button>
        {isEditingRoom ? (
          <button type="button" className="cx-header-button" onClick={manager.resetRoomForm} disabled={isRoomFormBusy}>
            <X size={16} aria-hidden="true" />
            {rt('cancel')}
          </button>
        ) : null}
      </div>
    </form>
  );
}
