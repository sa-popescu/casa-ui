// The section editor's first pane: the devices of the section with their
// switches, the toolbar to add devices or select some, and, while selecting,
// the buttons that move them or take them out of the room.
import React from 'react';
import { ListChecks, Move, Plus, Trash2 } from 'lucide-react';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { SectionEditorController } from './sectionEditorController';
import { SectionTargetRow } from './SectionTargetRow';

export function SectionListPane({
  controller,
  areas,
  activeRoomId,
  lockoutEditor,
}: {
  controller: SectionEditorController;
  // Every room the selection could move to, this one included.
  areas: HaArea[];
  activeRoomId: string | undefined;
  // The light lockout editor, which the Lights section shows above its devices.
  lockoutEditor: React.ReactNode;
}) {
  const rt = useRoomsTranslations();
  const { editor, targets, actions } = controller;
  const { isSectionTargetSelectionMode, sectionActionBusy, sectionActionError } = editor;
  const { sectionEditTargets } = targets;
  const selectedCount = targets.selectedSectionTargets.length;
  const hasSelection = selectedCount > 0;
  const defaultMoveAreaId =
    areas.find((area) => area.area_id !== activeRoomId)?.area_id ?? '';
  return (
    <>
      <div className="cx-rooms-toolbar" role="toolbar" aria-label={rt('editSection', { section: editor.editingRoomSection?.label ?? '' })}>
        {isSectionTargetSelectionMode ? (
          <>
            <span className="cx-rooms-toolbar__status" aria-live="polite">
              {hasSelection ? rt(selectedCount === 1 ? 'selectedOne' : 'selectedMany', { count: selectedCount }) : rt('selectDevices')}
            </span>
            <button
              type="button"
              className="cx-header-button"
              onClick={() => editor.showSectionMovePane(defaultMoveAreaId)}
              disabled={!hasSelection || sectionActionBusy || areas.length <= 1}
            >
              <Move size={16} aria-hidden="true" />
              {rt('move')}
            </button>
            <button
              type="button"
              className="cx-rooms-danger-button"
              onClick={actions.removeSelectedSectionTargets}
              disabled={!hasSelection || sectionActionBusy}
            >
              <Trash2 size={16} aria-hidden="true" />
              {rt('removeFromRoom')}
            </button>
            <button
              type="button"
              className="cx-primary-button"
              onClick={editor.cancelSectionTargetSelection}
              disabled={sectionActionBusy}
            >
              {rt('done')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="cx-header-button"
              onClick={editor.showSectionAddPane}
              disabled={sectionActionBusy}
            >
              <Plus size={16} aria-hidden="true" />
              {rt('addDevices')}
            </button>
            <button
              type="button"
              className="cx-header-button"
              onClick={editor.enterSectionSelectionMode}
              disabled={sectionActionBusy || sectionEditTargets.length === 0}
            >
              <ListChecks size={16} aria-hidden="true" />
              {rt('select')}
            </button>
          </>
        )}
      </div>
      {sectionActionError ? <p className="cx-rooms-error" role="alert">{sectionActionError}</p> : null}
      {sectionEditTargets.length > 0 ? (
        <p className="cx-rooms-hint">{isSectionTargetSelectionMode ? rt('selectHint') : rt('editorHint')}</p>
      ) : null}
      {lockoutEditor}
      {sectionEditTargets.length > 0 ? (
        <ul className="cx-rooms-list">
          {sectionEditTargets.map((target) => (
            <SectionTargetRow
              key={target.id}
              target={target}
              isSelectionMode={isSectionTargetSelectionMode}
              isSelected={Boolean(editor.selectedSectionTargetIds[target.id])}
              busy={sectionActionBusy}
              onToggleSelected={editor.toggleSectionTargetSelection}
              onToggleVisibility={actions.toggleRoomEntityVisibility}
            />
          ))}
        </ul>
      ) : (
        <div className="cx-rooms-empty">
          <p className="cx-rooms-empty__text">
            <span className="cx-rooms-empty__title">{rt('emptySection')}</span>
            {rt('emptySectionAction')}
          </p>
        </div>
      )}
    </>
  );
}
