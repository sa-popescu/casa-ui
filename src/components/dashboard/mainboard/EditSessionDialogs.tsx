import React from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import GlassModal from '../../ui/GlassModal';
import DashboardEditDraftRecoveryModal from '../DashboardEditDraftRecoveryModal';
import { DashboardRecoveryModal, SecondaryWorkspaceLoading } from './mainBoardWorkspaces';
import type { DashboardPersistence } from './useDashboardPersistence';
import type { EditModeState, EditorSession } from './useEditorSession';
import type { EditorSessionActions } from './useEditorSessionActions';

/**
 * The dialogs of an edit session: confirming entry, exit or a reload; a newer
 * layout from another device; and the recovery of a session a reload or a
 * crash interrupted.
 */
export function EditSessionDialogs({
  editMode,
  session,
  actions,
  persistence,
}: {
  editMode: EditModeState;
  session: EditorSession;
  actions: EditorSessionActions;
  persistence: DashboardPersistence;
}) {
  const { t } = useI18n();
  const { editConfirm, setEditConfirm } = editMode;
  const { isDashboardSaveBusy, hasUnsavedDashboardEdits } = session;
  const { requiresDashboardLayoutMigration, isDashboardConflictOpen, setIsDashboardConflictOpen } = persistence;
  const pendingRemoteUpdate = persistence.persistence.pendingRemoteUpdate;
  const visibleDashboardRecovery = actions.visibleDashboardRecovery;

  return (
    <>
      <GlassModal
        isOpen={Boolean(editConfirm)}
        onClose={() => {
          if (!isDashboardSaveBusy) setEditConfirm(null);
        }}
        eyebrow={editConfirm === 'enter' ? t('dashboard.edit.eyebrow.enter') : editConfirm === 'refresh' ? t('dashboard.edit.eyebrow.refresh') : t('dashboard.edit.eyebrow.exit')}
        title={editConfirm === 'enter' ? t('dashboard.edit.title.enter') : editConfirm === 'refresh' ? t('dashboard.edit.title.refresh') : t('dashboard.edit.title.exit')}
        description={
          editConfirm === 'enter'
            ? requiresDashboardLayoutMigration
              ? t('dashboard.edit.description.migration')
              : t('dashboard.edit.description.enter')
            : editConfirm === 'refresh'
              ? hasUnsavedDashboardEdits
                ? t('dashboard.edit.description.refreshDirty')
                : t('dashboard.edit.description.refreshClean')
              : hasUnsavedDashboardEdits
                ? t('dashboard.edit.description.exitDirty')
                : t('dashboard.edit.description.exitClean')
        }
        variant="responsive"
        size="md"
        zIndex={230}
        showCloseButton={false}
        bodyClassName="hidden"
        footer={
          <>
            <button type="button" disabled={isDashboardSaveBusy} onClick={() => setEditConfirm(null)} className="ui-button px-4 py-2 text-sm">
              {t('dashboard.edit.cancel')}
            </button>
            {editConfirm === 'exit' && hasUnsavedDashboardEdits ? (
              <button
                type="button"
                disabled={isDashboardSaveBusy}
                onClick={session.discardDashboardEditSession}
                className="ui-button px-4 py-2 text-sm font-semibold"
              >
                {t('dashboard.edit.discard')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={isDashboardSaveBusy}
              onClick={() => void actions.confirmEditAction()}
              className={`ui-button px-4 py-2 text-sm font-semibold ${
                editConfirm === 'enter' ? 'ui-button-primary' : 'ui-button-danger'
              }`}
            >
              {isDashboardSaveBusy
                ? t('dashboard.save.saving')
                : editConfirm === 'enter'
                ? requiresDashboardLayoutMigration
                  ? t('dashboard.edit.transfer')
                  : t('dashboard.edit.activate')
                : editConfirm === 'refresh'
                  ? t('dashboard.edit.reload')
                  : hasUnsavedDashboardEdits
                    ? t('dashboard.edit.saveExit')
                    : t('dashboard.edit.exitShort')}
            </button>
          </>
        }
      />

      <GlassModal
        isOpen={isDashboardConflictOpen}
        onClose={() => setIsDashboardConflictOpen(false)}
        eyebrow={pendingRemoteUpdate ? t('home.remote.updateEyebrow') : t('home.remote.conflictEyebrow')}
        title={pendingRemoteUpdate
          ? t('home.remote.availableTitle', { revision: pendingRemoteUpdate.revision })
          : t('home.remote.changedTitle')}
        description={pendingRemoteUpdate
          ? hasUnsavedDashboardEdits
            ? t('home.remote.draftDescription')
            : t('home.remote.applyDescription')
          : t('home.remote.conflictDescription')}
        variant="responsive"
        size="md"
        zIndex={240}
        showCloseButton={false}
        bodyClassName="hidden"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsDashboardConflictOpen(false)}
              className="ui-button px-4 py-2 text-sm"
            >
              {hasUnsavedDashboardEdits ? t('home.remote.continue') : t('home.remote.later')}
            </button>
            <button
              type="button"
              onClick={pendingRemoteUpdate
                ? actions.applyPendingDashboardRemoteUpdate
                : actions.reloadAfterDashboardConflict}
              className="ui-button ui-button-primary px-4 py-2 text-sm font-semibold"
            >
              {pendingRemoteUpdate
                ? hasUnsavedDashboardEdits
                  ? t('home.remote.discardApply')
                  : t('home.remote.apply')
                : t('home.remote.loadHa')}
            </button>
          </>
        }
      />

      {visibleDashboardRecovery ? (
        <React.Suspense fallback={<SecondaryWorkspaceLoading label={t('home.remote.recoveryLoading')} overlay />}>
          <DashboardRecoveryModal
            snapshot={visibleDashboardRecovery}
            onKeepCurrent={actions.keepCurrentDashboardAfterRecovery}
            onRestore={actions.restoreDashboardFromRecovery}
          />
        </React.Suspense>
      ) : null}

      <DashboardEditDraftRecoveryModal
        draft={actions.visibleDashboardEditDraft}
        hasRevisionConflict={actions.dashboardEditDraftHasRevisionConflict}
        onResume={actions.resumePendingDashboardEditDraft}
        onDiscard={actions.discardPendingDashboardEditDraft}
      />
    </>
  );
}
