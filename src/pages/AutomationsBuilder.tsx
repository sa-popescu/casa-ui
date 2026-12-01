/**
 * The Automations page: every automation Home Assistant runs in one list, and
 * the builder that writes new ones. This file only puts the page together;
 * the list, the builder, the records and the Home Assistant side each live in
 * their own folder under ./automations/.
 */
import React from 'react';
import type {
  HaApiCaller,
  HaRestCaller,
  HaServiceCaller,
} from '../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../i18n/I18nProvider';
import type { HaConnectionStatus } from '../services/haConnectionState';
import type { HaEntityStateMap } from '../types/ha';
import AutomationList from './automations/AutomationList';
import SearchControls from './automations/SearchControls';
import SelectionModal from './automations/SelectionModal';
import { joinAutomationEntries } from './automations/automationEntries';
import { useAutomationRecordsStore } from './automations/automationRecordsStore';
import type { BuilderEntry, BuilderRecord } from './automations/automationTypes';
import { HaAutomationEditor, type EditedHaAutomation } from './automations/HaAutomationEditor';
import { BuilderSheet } from './automations/builder/BuilderSheet';
import { isValidTimeValue } from './automations/builder/timeValue';
import { useAutomationSave } from './automations/builder/useAutomationSave';
import { useBuilderDraft } from './automations/builder/useBuilderDraft';
import { useBuilderOptions } from './automations/builder/useBuilderOptions';
import { useEditedRecordGuard } from './automations/builder/useEditedRecordGuard';
import { createHaAutomations } from './automations/ha/haAutomations';
import { useAutomationConfigChannel } from './automations/ha/useAutomationConfigChannel';
import { useAutomationListActions } from './automations/list/useAutomationListActions';
import { useAutomationListFilters } from './automations/list/useAutomationListFilters';
import { usePruneMissingRecords } from './automations/list/usePruneMissingRecords';
import { AutomationsHeader } from './automations/page/AutomationsHeader';
import { SyncNotice } from './automations/page/SyncNotice';
import { resolveSyncNotice } from './automations/page/syncNoticeModel';
import { useAutomationWriteAccess } from './automations/page/useAutomationWriteAccess';
import './automations/automations.css';

type AutomationsBuilderProps = {
  haStates?: HaEntityStateMap;
  haStatus?: HaConnectionStatus;
  canManageAutomations?: boolean;
  automationConfigChannelAvailable?: boolean;
  currentUserId?: string;
  onCallService?: HaServiceCaller;
  onCallRest?: HaRestCaller;
  onCallApi?: HaApiCaller;
};

export function AutomationsBuilder({
  haStates = {},
  haStatus = 'disconnected',
  canManageAutomations = false,
  automationConfigChannelAvailable = false,
  currentUserId = '',
  onCallService,
  onCallRest,
  onCallApi,
}: AutomationsBuilderProps) {
  const { t, locale } = useI18n();
  // An automation made outside the builder, open in its own editor.
  const [haEditing, setHaEditing] = React.useState<EditedHaAutomation | null>(null);

  const connected = haStatus === 'connected';
  const hasHaSnapshot = connected && Object.keys(haStates).length > 0;

  // The builder's records are shared through Home Assistant; writing them
  // takes an administrator, like writing the automations themselves.
  const {
    records,
    syncState,
    updateRecords,
    retry: retrySync,
  } = useAutomationRecordsStore({
    connected,
    callApi: onCallApi ?? null,
    canWrite: canManageAutomations,
    userId: currentUserId,
  });
  // The same list, seen with the fields the builder wrote (see BuilderRecord).
  const savedAutomations = records as BuilderRecord[];

  const draft = useBuilderDraft();
  const { event, actions, conditions, showCondition, eventTime, editingId, activeMenu } = draft;

  const { canWriteAutomations, writeBlockedReason } = useAutomationWriteAccess({
    connected,
    automationConfigChannelAvailable,
    canManageAutomations,
    onCallRest,
  });

  const haAutomations = React.useMemo(
    () => createHaAutomations(haStates, locale),
    [haStates, locale],
  );

  const entries = React.useMemo(
    () => joinAutomationEntries(savedAutomations, haAutomations) as BuilderEntry[],
    [haAutomations, savedAutomations],
  );

  const menuMap = useBuilderOptions(haStates);
  const activeMenuData = activeMenu ? menuMap[activeMenu] : null;

  const filters = useAutomationListFilters(entries);

  usePruneMissingRecords({
    entries,
    haAutomationCount: haAutomations.length,
    hasHaSnapshot,
    canManageAutomations,
    updateRecords,
  });

  useEditedRecordGuard({ editingId, savedAutomations, onRecordGone: draft.cancelEdit });

  const { saveAutomationConfigOnHa, deleteAutomationConfigOnHa } = useAutomationConfigChannel(onCallRest);

  const { isSaving, saveAutomation } = useAutomationSave({
    draft,
    savedAutomations,
    haAutomations,
    canWriteAutomations,
    writeBlockedReason,
    saveAutomationConfigOnHa,
    updateRecords,
  });

  const canSave = Boolean(
    event &&
      actions.length > 0 &&
      actions.every((item) => item.serviceDomain && item.serviceName) &&
      canWriteAutomations &&
      !isSaving &&
      (!showCondition || conditions.length > 0) &&
      (event.triggerType !== 'time' || isValidTimeValue(eventTime)),
  );

  const list = useAutomationListActions({
    connected,
    onCallService,
    savedAutomations,
    canWriteAutomations,
    writeBlockedReason,
    deleteAutomationConfigOnHa,
    updateRecords,
    editingId,
    onEditedRecordDeleted: draft.cancelEdit,
  });
  const { listError, setListError } = list;

  const activeCount = entries.filter((entry) => entry.ha?.state === 'on').length;
  const syncNotice = resolveSyncNotice({ connected, canManageAutomations, syncState, t });

  return (
    <div className="cx-page cx-automations">
      <AutomationsHeader
        totalCount={entries.length}
        activeCount={activeCount}
        onNewAutomation={draft.openNewAutomation}
      />

      <SyncNotice notice={syncNotice} onRetry={retrySync} />

      <SearchControls
        searchQuery={filters.searchQuery}
        onSearchQueryChange={filters.setSearchQuery}
        statusFilter={filters.statusFilter}
        onStatusFilterChange={filters.setStatusFilter}
        sortBy={filters.sortBy}
        onSortByChange={filters.setSortBy}
        sourceFilter={filters.sourceFilter}
        onSourceFilterChange={filters.setSourceFilter}
      />

      {listError ? (
        <p className="cx-automations-notice" data-tone="danger" role="alert">{listError}</p>
      ) : null}

      <AutomationList
        entries={filters.filteredEntries}
        totalCount={entries.length}
        connected={connected}
        canWrite={canWriteAutomations}
        busyKey={list.busyKey}
        deletingId={list.deletingId}
        onToggle={list.toggleAutomation}
        onRun={list.runAutomation}
        onEdit={draft.editAutomation}
        onEditHa={setHaEditing}
        onDelete={list.deleteAutomation}
      />

      <HaAutomationEditor
        automation={haEditing}
        canWrite={canWriteAutomations}
        writeBlockedReason={writeBlockedReason}
        onCallRest={onCallRest}
        onCallApi={onCallApi}
        onClose={() => setHaEditing(null)}
        onSaved={() => setListError(null)}
      />

      <BuilderSheet
        draft={draft}
        canSave={canSave}
        onSave={saveAutomation}
        connected={connected}
        isSaving={isSaving}
        writeBlockedReason={writeBlockedReason}
      />

      <SelectionModal
        isOpen={Boolean(activeMenuData)}
        kind={activeMenu}
        title={activeMenuData?.title ?? ''}
        options={activeMenuData?.options ?? []}
        connected={connected}
        onSelect={draft.selectMenuItem}
        onClose={draft.closeMenu}
      />
    </div>
  );
}

export default AutomationsBuilder;
