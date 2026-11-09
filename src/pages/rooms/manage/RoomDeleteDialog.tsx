// The confirmation before a room is deleted: a Home Assistant area is deleted
// from Home Assistant, a room of this browser only from here. It cannot be
// dismissed while the deletion runs.
import { Trash2 } from 'lucide-react';
import GlassModal from '../../../components/ui/GlassModal';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomManager } from './useRoomManager';

export function RoomDeleteDialog({ manager }: { manager: RoomManager }) {
  const rt = useRoomsTranslations();
  const candidate = manager.roomDeleteCandidate;
  const isDeleting = candidate ? manager.areaActionById[candidate.id] === 'deleting' : false;
  return (
    <GlassModal
      isOpen={Boolean(candidate)}
      onClose={() => manager.setRoomDeleteCandidate(null)}
      eyebrow={candidate?.source === 'ha' ? rt('deleteHaArea') : rt('deleteRoom')}
      title={candidate?.name ?? ''}
      description={
        candidate
          ? candidate.source === 'ha'
            ? rt('areaDeleteConfirm', { name: candidate.name })
            : rt('roomDeleteConfirm', { name: candidate.name })
          : undefined
      }
      size="sm"
      closeLabel={rt('cancel')}
      dismissible={!isDeleting}
      footerClassName="grid grid-cols-2"
      footer={
        <>
          <button type="button" className="cx-header-button" onClick={() => manager.setRoomDeleteCandidate(null)} disabled={isDeleting}>
            {rt('cancel')}
          </button>
          <button
            type="button"
            className="cx-rooms-danger-button"
            onClick={() => {
              if (!candidate) return;
              if (candidate.source === 'ha') {
                void manager.removeHaArea(candidate.id);
              } else {
                manager.removeCustomRoom(candidate.id);
              }
            }}
            disabled={isDeleting}
          >
            <Trash2 size={16} aria-hidden="true" />
            {isDeleting ? rt('deleting') : rt('delete')}
          </button>
        </>
      }
    >
      {candidate && manager.areaErrorById[candidate.id] ? (
        <p className="cx-rooms-error" role="alert">{manager.areaErrorById[candidate.id]}</p>
      ) : null}
    </GlassModal>
  );
}
