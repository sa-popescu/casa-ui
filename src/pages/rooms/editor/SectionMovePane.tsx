// The section editor's "move" pane: the selected devices, the rooms they can
// move to (not this one), and the button that moves them.
import { Check, Move } from 'lucide-react';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { formatGroupTitle } from '../roomTextModel';
import { SectionBackButton } from './SectionBackButton';
import type { SectionEditorController } from './sectionEditorController';

export function SectionMovePane({
  controller,
  areas,
  activeRoomId,
}: {
  controller: SectionEditorController;
  areas: HaArea[];
  activeRoomId: string | undefined;
}) {
  const rt = useRoomsTranslations();
  const { editor, targets, actions } = controller;
  const { sectionActionBusy, sectionActionError, sectionMoveTargetAreaId } = editor;
  const { selectedSectionTargets } = targets;
  const selectedCount = selectedSectionTargets.length;
  const canMove = actions.canMoveSelectedTargets;
  return (
    <>
      <SectionBackButton
        sectionLabel={editor.editingRoomSection?.label ?? ''}
        onBack={editor.showSectionListPane}
        disabled={sectionActionBusy}
      />
      <h3 className="cx-rooms-subheading">{rt('moveDevices')}</h3>
      <p className="cx-rooms-hint">
        {selectedSectionTargets.map((target) => formatGroupTitle(target.name)).join(', ')}
      </p>
      <ul className="cx-rooms-list" aria-label={rt('destinationRoom')}>
        {areas.map((area) => {
          const isCurrentRoom = area.area_id === activeRoomId;
          const isSelectedArea = sectionMoveTargetAreaId === area.area_id;
          return (
            <li key={area.area_id}>
              <button
                type="button"
                className="cx-rooms-select-row"
                aria-pressed={isSelectedArea}
                onClick={() => editor.chooseSectionMoveTarget(area.area_id)}
                disabled={isCurrentRoom || sectionActionBusy}
              >
                <span className="cx-rooms-check" aria-hidden="true">
                  {isSelectedArea ? <Check size={14} strokeWidth={3} /> : null}
                </span>
                <span className="cx-rooms-row__text">
                  <span className="cx-rooms-row__name">{area.name}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {sectionActionError ? <p className="cx-rooms-error" role="alert">{sectionActionError}</p> : null}
      <button
        type="button"
        className="cx-primary-button"
        onClick={actions.moveSelectedSectionTargets}
        disabled={!canMove || sectionActionBusy}
      >
        <Move size={16} aria-hidden="true" />
        {sectionActionBusy ? rt('moving') : rt(selectedCount === 1 ? 'moveDeviceOne' : 'moveDevices')}
      </button>
    </>
  );
}
