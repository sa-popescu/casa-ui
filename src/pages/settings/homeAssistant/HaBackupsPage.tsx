// Every backup Home Assistant knows of, on every backup location: when, how
// large, where, made automatically or by hand. Back up now, Download and
// Delete here; restoring stays in Home Assistant, opened inside Casa UI.

import { useState } from 'react';
import { DownloadCloud, Plus } from 'lucide-react';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  HA_ADMIN_BACKUPS_TYPE,
  HA_ADMIN_BACKUP_CREATE_TYPE,
  HA_ADMIN_BACKUP_DELETE_TYPE,
  HA_ADMIN_BACKUP_DOWNLOAD_TYPE,
  parseHaBackupDownload,
  parseHaBackups,
  type HaBackup,
} from '../../../services/haAdminProtocol';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton, useHaDateTime } from './HaAdminParts';
import { haEmbeddedPageRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const BACKUPS_MESSAGE = { type: HA_ADMIN_BACKUPS_TYPE };

/** Bytes as the size a person reads: 512 MB, 1.4 GB. */
export function backupSize(bytes: number | null, formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string) {
  if (bytes === null || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${formatNumber(value, { maximumFractionDigits: value >= 100 || unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

/** Where a backup is kept, in a few words: this machine, or the integration's name. */
export function backupLocationLabel(location: string, localLabel: string) {
  if (location === 'hassio.local' || location === 'backup.local') return localLabel;
  const [domain, name] = location.split('.', 2);
  return name && name !== 'local' ? `${domain} (${name})` : domain ?? location;
}

function startDownload(path: string) {
  const link = document.createElement('a');
  link.href = path;
  link.rel = 'noopener';
  link.download = '';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function HaBackupsPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t, formatNumber } = useI18n();
  const { state, refresh } = useHaAdminResource(house, BACKUPS_MESSAGE, parseHaBackups);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [confirmDelete, setConfirmDelete] = useState<HaBackup | null>(null);
  const dateTime = useHaDateTime();

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;
  if (!state.value.available) {
    return (
      <p className="dashboard-content-surface rounded-xl px-4 py-4 text-sm text-[color:var(--ui-text-secondary)]">
        {t('haSettings.backups.unavailable')}
      </p>
    );
  }

  const create = async () => {
    const answer = await action.run('create', { type: HA_ADMIN_BACKUP_CREATE_TYPE }, t('haSettings.backups.started'));
    if (answer !== undefined) await refresh();
  };

  const download = async (backup: HaBackup) => {
    const answer = await action.run(
      `${backup.backupId}:download`,
      { type: HA_ADMIN_BACKUP_DOWNLOAD_TYPE, backup_id: backup.backupId },
      null,
    );
    const path = parseHaBackupDownload(answer);
    if (path) startDownload(path);
    else if (answer !== undefined) action.setFeedback({ tone: 'danger', text: t('haSettings.actionFailed') });
  };

  const remove = async (backup: HaBackup) => {
    const answer = await action.run(
      `${backup.backupId}:delete`,
      { type: HA_ADMIN_BACKUP_DELETE_TYPE, backup_id: backup.backupId },
      t('haSettings.backups.deleted', { name: backup.name }),
    );
    if (answer !== undefined) await refresh();
  };

  const { backups } = state.value;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void create()}
          disabled={action.busyKey === 'create' || state.value.inProgress}
          className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50"
        >
          <Plus size={16} aria-hidden="true" />
          {state.value.inProgress ? t('haSettings.backups.inProgress') : t('haSettings.backups.create')}
        </button>
        <button
          type="button"
          onClick={() => onNavigate(haEmbeddedPageRoute('backups'))}
          className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold"
        >
          {t('haSettings.backups.restoreInHa')}
        </button>
      </div>
      <HaListHeader
        text={backups.length === 0 ? t('haSettings.backups.none') : t('haSettings.backups.summary', { count: backups.length })}
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      />
      {state.value.failedLocations.length > 0 ? (
        <p className="text-sm text-[color:var(--ui-warning)]">
          {t('haSettings.backups.locationsFailed', { locations: state.value.failedLocations.join(', ') })}
        </p>
      ) : null}
      <HaAdminFeedbackLine feedback={action.feedback} />
      {backups.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {backups.map((backup) => {
            const busy = action.busyKey?.startsWith(`${backup.backupId}:`) ?? false;
            const details = [
              backupSize(backup.size, formatNumber),
              backup.locations.map((location) => backupLocationLabel(location, t('haSettings.backups.local'))).join(', '),
              backup.automatic ? t('haSettings.backups.automatic') : t('haSettings.backups.manual'),
            ].filter(Boolean);
            return (
              <li key={backup.backupId} className="space-y-2 px-4 py-3.5">
                <div>
                  <p className="text-sm font-medium">{dateTime(backup.date) || backup.name}</p>
                  <p className="mt-0.5 text-xs text-[color:var(--ui-text-secondary)]">{details.join(' · ')}</p>
                  {dateTime(backup.date) && backup.name ? (
                    <p className="mt-0.5 truncate text-xs text-[color:var(--ui-text-tertiary)]">{backup.name}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <HaSmallButton
                    busy={action.busyKey === `${backup.backupId}:download`}
                    disabled={busy}
                    onClick={() => void download(backup)}
                  >
                    <DownloadCloud size={12} aria-hidden="true" />
                    {t('haSettings.backups.download')}
                  </HaSmallButton>
                  <HaSmallButton
                    tone="danger"
                    busy={action.busyKey === `${backup.backupId}:delete`}
                    disabled={busy}
                    onClick={() => setConfirmDelete(backup)}
                  >
                    {t('haSettings.backups.delete')}
                  </HaSmallButton>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      <SettingsConfirmDialog
        isOpen={confirmDelete !== null}
        title={t('haSettings.backups.deleteTitle')}
        description={t('haSettings.backups.deleteDescription', { name: confirmDelete ? dateTime(confirmDelete.date) || confirmDelete.name : '' })}
        confirmLabel={t('haSettings.backups.delete')}
        tone="danger"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const backup = confirmDelete;
          setConfirmDelete(null);
          if (backup) void remove(backup);
        }}
      />
    </div>
  );
}
