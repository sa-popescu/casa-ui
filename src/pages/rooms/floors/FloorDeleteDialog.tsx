// The confirmation before a floor is deleted from Home Assistant. It cannot be
// dismissed while the deletion runs.
import { Trash2 } from 'lucide-react';
import GlassModal from '../../../components/ui/GlassModal';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { FloorManager } from './useFloorManager';

export function FloorDeleteDialog({ floors }: { floors: FloorManager }) {
  const rt = useRoomsTranslations();
  const candidate = floors.floorDeleteCandidate;
  const isDeleting = candidate ? floors.floorActionById[candidate.floor_id] === 'deleting' : false;
  return (
    <GlassModal
      isOpen={Boolean(candidate)}
      onClose={() => floors.setFloorDeleteCandidate(null)}
      eyebrow={rt('deleteFloorTitle')}
      title={candidate?.name ?? ''}
      description={rt('deleteFloorDescription')}
      size="sm"
      closeLabel={rt('cancel')}
      dismissible={!isDeleting}
      footerClassName="grid grid-cols-2"
      footer={
        <>
          <button type="button" className="cx-header-button" onClick={() => floors.setFloorDeleteCandidate(null)} disabled={isDeleting}>
            {rt('cancel')}
          </button>
          <button
            type="button"
            className="cx-rooms-danger-button"
            onClick={() => {
              if (candidate) void floors.removeHaFloor(candidate);
            }}
            disabled={isDeleting}
          >
            <Trash2 size={16} aria-hidden="true" />
            {isDeleting ? rt('deleting') : rt('delete')}
          </button>
        </>
      }
    >
      {candidate && floors.floorErrorById[candidate.floor_id] ? (
        <p className="cx-rooms-error" role="alert">{floors.floorErrorById[candidate.floor_id]}</p>
      ) : null}
    </GlassModal>
  );
}
