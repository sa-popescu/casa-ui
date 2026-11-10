/**
 * Which notice, if any, the page shows about the shared list of builder
 * records: read only, changes waiting to be sent, not storable, or offline.
 */
import type { AutomationsSyncState } from '../automationRecordsStore';
import type { Translate } from '../automationTypes';

export type SyncNoticeModel = {
  tone: 'info' | 'warning';
  text: string;
  // Whether the notice offers "try again".
  retry?: boolean;
};

export function resolveSyncNotice({
  connected,
  canManageAutomations,
  syncState,
  t,
}: {
  connected: boolean;
  canManageAutomations: boolean;
  syncState: AutomationsSyncState;
  t: Translate;
}): SyncNoticeModel | null {
  // Members read the shared list; saying so beats buttons that silently fail.
  let syncNotice: SyncNoticeModel | null = null;
  if (connected && !canManageAutomations) {
    syncNotice = { tone: 'info', text: t('automations.sync.readOnly') };
  } else if (syncState === 'pending') {
    syncNotice = { tone: 'warning', text: t('automations.sync.pending'), retry: connected };
  } else if (syncState === 'unsupported') {
    syncNotice = { tone: 'warning', text: t('automations.sync.unsupported') };
  } else if (!connected) {
    syncNotice = { tone: 'info', text: t('automations.sync.offline') };
  }
  return syncNotice;
}
