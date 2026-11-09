// The section editor's "add devices" pane: a search, the devices of the
// section's kind from other rooms (or hidden in this one) to pick, and the
// button that adds the picked ones.
import { Check, Plus, Search } from 'lucide-react';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { ROOM_FORM_INPUT_CLASS } from '../roomFormClasses';
import { SectionBackButton } from './SectionBackButton';
import type { SectionEditorController } from './sectionEditorController';
import { TargetIcon } from './TargetIcon';
import { TargetText } from './TargetText';

export function SectionAddPane({
  controller,
  areaById,
}: {
  controller: SectionEditorController;
  areaById: Map<string, HaArea>;
}) {
  const rt = useRoomsTranslations();
  const { editor, targets, actions } = controller;
  const { sectionActionBusy, sectionActionError, selectedSectionAddTargetIds } = editor;
  const { visibleSectionAddCandidates } = targets;
  const selectedAddCount = targets.selectedSectionAddTargets.length;
  const addLabel =
    selectedAddCount === 0
      ? rt('selectDevices')
      : selectedAddCount === 1
        ? rt('addDeviceOne')
        : rt('addDeviceMany', { count: selectedAddCount });
  return (
    <>
      <SectionBackButton
        sectionLabel={editor.editingRoomSection?.label ?? ''}
        onBack={editor.showSectionListPane}
        disabled={sectionActionBusy}
      />
      <h3 className="cx-rooms-subheading">{rt('addDevice')}</h3>
      <label className="cx-rooms-field">
        <span className="sr-only">{rt('searchDevice')}</span>
        <span className="relative block">
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--ui-text-secondary)]" />
          <input
            type="search"
            value={editor.sectionDeviceSearch}
            onChange={(event) => editor.setSectionDeviceSearch(event.target.value)}
            className={`${ROOM_FORM_INPUT_CLASS} cx-rooms-input--search`}
            placeholder={rt('searchDevice')}
          />
        </span>
      </label>
      {selectedAddCount > 0 ? (
        <div className="cx-rooms-toolbar">
          <span className="cx-rooms-toolbar__status" aria-live="polite">
            {rt(selectedAddCount === 1 ? 'selectedOne' : 'selectedMany', { count: selectedAddCount })}
          </span>
          <button
            type="button"
            className="cx-link-button"
            onClick={editor.clearSectionAddSelection}
            disabled={sectionActionBusy}
          >
            {rt('clear')}
          </button>
        </div>
      ) : null}
      {visibleSectionAddCandidates.length > 0 ? (
        <ul className="cx-rooms-list">
          {visibleSectionAddCandidates.map((target) => {
            const areaLabel = target.areaId ? areaById.get(target.areaId)?.name ?? rt('otherRoom') : rt('noRoom');
            const isSelected = Boolean(selectedSectionAddTargetIds[target.id]);
            return (
              <li key={target.id}>
                <button
                  type="button"
                  className="cx-rooms-select-row"
                  onClick={() => editor.toggleSectionAddTargetSelection(target.id)}
                  disabled={sectionActionBusy}
                  aria-pressed={isSelected}
                >
                  <span className="cx-rooms-check" aria-hidden="true">
                    {isSelected ? <Check size={14} strokeWidth={3} /> : null}
                  </span>
                  <TargetIcon domain={target.domains[0] ?? ''} />
                  <TargetText target={target} extra={`${areaLabel} · ${target.subtitle}`} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="cx-rooms-empty">
          <p className="cx-rooms-empty__text">
            <span className="cx-rooms-empty__title">{rt('noDevicesAvailable')}</span>
            {rt('noDevicesSearchDescription')}
          </p>
        </div>
      )}
      {sectionActionError ? <p className="cx-rooms-error" role="alert">{sectionActionError}</p> : null}
      <button
        type="button"
        className="cx-primary-button"
        onClick={actions.addSelectedSectionTargets}
        disabled={!actions.canAddSelectedTargets || sectionActionBusy}
      >
        <Plus size={16} aria-hidden="true" />
        {sectionActionBusy ? rt('adding') : addLabel}
      </button>
    </>
  );
}
