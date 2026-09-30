import React from 'react';
import { compactKindForEntity, hasCompactDetail } from '../../../compact/detail/CompactDeviceSheet';
import { CommandToasts } from '../../../compact/shell/CommandToasts';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaConnectionStatus } from '../../../services/haConnectionState';
import type { HaEntityStore } from '../../../services/haEntityStore';
import type { Widget } from '../../../types/dashboardModels';
import { DashboardEditToolbar } from '../DashboardEditToolbar';
import { GuidedSetupOverlay, SecondaryWorkspaceLoading } from './mainBoardWorkspaces';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { DeviceCommands } from './useDeviceCommands';
import type { EditorSession } from './useEditorSession';
import type { EditorSessionActions } from './useEditorSessionActions';
import type { useMainGuides } from './useMainGuides';

/** Undo, redo and save while editing a page other than Home, on larger screens. */
export function EditToolbarLayer({
  session,
  actions,
  persistence,
}: {
  session: EditorSession;
  actions: EditorSessionActions;
  persistence: DashboardPersistence;
}) {
  return (
    <div className="cx-edit-toolbar fixed right-5 top-[calc(var(--app-safe-top)+0.75rem)] z-[215]">
      <DashboardEditToolbar
        saveStatus={actions.dashboardLayoutSaveStatus}
        canUndo={session.canUndoDashboardEdit}
        canRedo={session.canRedoDashboardEdit}
        onUndo={session.undoDashboardEdit}
        onRedo={session.redoDashboardEdit}
        remoteRevision={persistence.persistence.pendingRemoteUpdate?.revision}
        onRemoteUpdateClick={() => persistence.setIsDashboardConflictOpen(true)}
        onSave={() => {
          void actions.saveDashboardEditsNow();
        }}
        saveBusy={session.isDashboardSaveBusy}
      />
    </div>
  );
}

/** The first-run guide over Home, loaded only while one is showing. */
export function MainGuideLayer({
  guides,
  isEditMode,
}: {
  guides: ReturnType<typeof useMainGuides>;
  isEditMode: boolean;
}) {
  const { t } = useI18n();
  const guide = guides.activeMainGuide;
  if (!guide) {
    return null;
  }
  return (
    <React.Suspense fallback={<SecondaryWorkspaceLoading label={t('surface.loading.guide')} overlay />}>
      <GuidedSetupOverlay
        isOpen
        tag={guide.tag}
        heading={guide.heading}
        description={guide.description}
        steps={guides.activeMainGuideSteps}
        onDismiss={guides.dismissActiveMainGuide}
        isStepComplete={(step) => step.id === 'edit-mode' && isEditMode}
        completeLabel={guide.completeLabel}
        skipLabel={guide.skipLabel}
      />
    </React.Suspense>
  );
}

/**
 * Failed and unconfirmed commands, late confirmations and the connection to
 * Home Assistant, as short toasts; the inbox keeps the full list.
 */
export function BoardCommandToasts({
  commands,
  haStatus,
  store,
  widgets,
  onOpenEntity,
}: {
  commands: Pick<DeviceCommands, 'commandStatuses'>;
  haStatus: HaConnectionStatus;
  store: Pick<HaEntityStore, 'getSnapshot'>;
  widgets: Widget[];
  onOpenEntity: (entityId: string) => void;
}) {
  return (
    <CommandToasts
      statuses={commands.commandStatuses}
      haStatus={haStatus}
      // Read for names when a toast appears; every command status renders
      // the board again, so the map is current then.
      entities={store.getSnapshot()}
      onOpenEntity={onOpenEntity}
      canOpenEntity={(entityId) =>
        widgets.some((widget) => widget.entityId === entityId && (widget.kind === 'lock' || hasCompactDetail(widget))) ||
        Boolean(compactKindForEntity(entityId)) ||
        entityId.startsWith('lock.')
      }
    />
  );
}
