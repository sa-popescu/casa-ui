// The System page's update centre: the first update entities, and the
// button that installs every available update for an administrator.

import { DownloadCloud } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { STATUS_DOT } from '../statusTone';
import type { UpdateEntityMatch } from './updateEntitiesModel';
import { BentoCard } from './parts/BentoCard';
import { LiquidButton } from './parts/LiquidButton';
import { StatusChip } from './parts/StatusChip';

export function UpdatesCard({
  updateEntities,
  availableUpdates,
  canMaintainSystem,
  isConnected,
  isActionBusy,
  onUpdateAll,
  onOpenUpdates,
}: {
  updateEntities: UpdateEntityMatch[];
  availableUpdates: UpdateEntityMatch[];
  canMaintainSystem: boolean;
  isConnected: boolean;
  isActionBusy: boolean;
  onUpdateAll: () => void;
  onOpenUpdates: () => void;
}) {
  const { t } = useI18n();
  const visibleUpdates = updateEntities.slice(0, 3);
  return (
    <BentoCard
      icon={DownloadCloud}
      title={t('settings.system.updates')}
      subtitle={updateEntities.length > 0 ? t('settings.system.monitoredComponents', { count: updateEntities.length }) : t('settings.system.noUpdateEntities')}
      className="sm:col-span-2 lg:col-span-2"
      onTitleClick={updateEntities.length > 0 ? onOpenUpdates : undefined}
      headerRight={
        availableUpdates.length > 0 ? <StatusChip tone="warn">{availableUpdates.length}</StatusChip> : null
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {visibleUpdates.length === 0 ? (
            <p className="rounded-xl bg-[color:var(--ui-surface-glass)] px-3 py-6 text-center text-xs font-medium text-[color:var(--ui-text-secondary)]">
              {t('settings.system.noUpdates')}
            </p>
          ) : (
            visibleUpdates.map((update) => (
              <div
                key={update.entityId}
                className="flex items-center gap-2.5 rounded-lg border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-glass)] px-3 py-2"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[update.available ? 'warn' : 'ok']}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[color:var(--ui-text-primary)]">{update.title}</p>
                  <p className="truncate text-[10px] text-[color:var(--ui-text-secondary)]">
                    {update.available && update.latest
                      ? `${update.installed || '—'} → ${update.latest}`
                      : update.installed || t('settings.system.updated')}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
        {canMaintainSystem ? (
          <div className="mt-3">
            <LiquidButton
              onClick={onUpdateAll}
              disabled={!isConnected || availableUpdates.length === 0 || isActionBusy}
            >
              <DownloadCloud size={16} />
              {availableUpdates.length > 0 ? t('settings.system.updateAll', { count: availableUpdates.length }) : t('settings.system.allUpdated')}
            </LiquidButton>
          </div>
        ) : availableUpdates.length > 0 ? (
          <p className="mt-3 text-xs font-medium text-[color:var(--ui-text-secondary)]">
            {t('settings.updates.adminOnly')}
          </p>
        ) : null}
      </div>
    </BentoCard>
  );
}
