// The three parts of the section editor, handed together to its sheet and
// panes: its state, the rows it lists, and what it changes.
import type { SectionDeviceActions } from './useSectionDeviceActions';
import type { SectionEditorState } from './useSectionEditorState';
import type { SectionEditorTargets } from './useSectionEditorTargets';

export type SectionEditorController = {
  editor: SectionEditorState;
  targets: SectionEditorTargets;
  actions: SectionDeviceActions;
};
