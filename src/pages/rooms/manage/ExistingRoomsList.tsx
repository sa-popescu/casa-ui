// Every room in the room manager, each with its pencil (edit it in the form
// above) and its bin (delete it after a confirmation), and what it is busy
// with or what went wrong.
import { Pencil, Trash2 } from 'lucide-react';
import { SectionHeader } from '../../../components/compact';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomTab } from '../roomsTypes';
import type { RoomManager } from './useRoomManager';

export function ExistingRoomsList({
  manager,
  roomTabs,
  areas,
  canDeleteHaAreas,
}: {
  manager: RoomManager;
  roomTabs: RoomTab[];
  areas: HaArea[];
  // Deleting a Home Assistant area needs the host's API.
  canDeleteHaAreas: boolean;
}) {
  const rt = useRoomsTranslations();
  const { areaActionById, areaErrorById, editingRoom } = manager;
  return (
    <section className="flex flex-col gap-2.5" aria-labelledby="rooms-existing-title">
      <SectionHeader id="rooms-existing-title" as="h3" title={rt('existingRooms')} meta={String(roomTabs.length)} />
      <ul className="cx-rooms-list">
        {roomTabs.map((tab) => {
          const haArea = tab.source === 'ha' ? areas.find((area) => area.area_id === tab.id) ?? null : null;
          const areaAction = areaActionById[tab.id];
          const areaError = areaErrorById[tab.id];
          const isBusy = Boolean(areaAction);
          return (
            <li key={`manager-${tab.id}`} className="cx-edit-row">
              <span className="cx-rooms-row__text">
                <span className="cx-rooms-row__name">{tab.name}</span>
                <span className="cx-rooms-row__meta">
                  {areaAction
                    ? areaAction === 'saving'
                      ? rt('savingArea')
                      : rt('deletingArea')
                    : areaError ?? (tab.source === 'ha' ? rt('haAreaShort') : rt('local'))}
                </span>
              </span>
              <span className="cx-edit-row__controls">
                <button
                  type="button"
                  className="cx-rooms-icon-button"
                  onClick={() => manager.startEditRoom(tab, haArea)}
                  disabled={isBusy || (tab.source === 'ha' && !haArea)}
                  aria-label={`${tab.source === 'ha' ? rt('editHaArea') : rt('editRoom')}: ${tab.name}`}
                  aria-pressed={editingRoom?.id === tab.id}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="cx-rooms-icon-button"
                  data-danger
                  onClick={() => manager.setRoomDeleteCandidate({ id: tab.id, name: haArea?.name || tab.name, source: tab.source })}
                  disabled={isBusy || (tab.source === 'ha' && !canDeleteHaAreas)}
                  aria-label={`${tab.source === 'ha' ? rt('deleteHaArea') : rt('deleteRoom')}: ${tab.name}`}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="cx-rooms-hint">{rt('roomStorageDescription')}</p>
    </section>
  );
}
