import { Redo2, Save, Sparkles, TriangleAlert, Undo2 } from 'lucide-react';
import type { DashboardLayoutSaveStatus } from '../../services/dashboard/layoutSaveResult';
import { DashboardSaveIndicator } from './DashboardSaveIndicator';
import { useI18n } from '../../i18n/I18nProvider';

type DashboardEditToolbarProps = {
  saveStatus: DashboardLayoutSaveStatus;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  embedded?: boolean;
  remoteRevision?: number | null;
  onRemoteUpdateClick?: () => void;
  /** Rebuilds the sections Casa UI generated from Home Assistant. Absent when it cannot run. */
  onRegenerate?: () => void;
  /**
   * Saves without leaving edit mode. Offered only while there is something to
   * save or the last save failed, where it doubles as the retry.
   */
  onSave?: () => void;
  saveBusy?: boolean;
};

export function DashboardEditToolbar({
  saveStatus,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  embedded = false,
  remoteRevision = null,
  onRemoteUpdateClick,
  onRegenerate,
  onSave,
  saveBusy = false,
}: DashboardEditToolbarProps) {
  const { t } = useI18n();
  const canOfferSave = Boolean(onSave) && (saveStatus.phase === 'dirty' || saveStatus.phase === 'error');
  return (
    <div className="flex items-center gap-2">
      <div
        className={`${embedded ? '' : 'ui-panel'} flex min-h-11 items-center rounded-full p-1`}
        role={embedded ? 'group' : 'toolbar'}
        aria-label={t('dashboard.history')}
      >
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className="flex min-h-9 min-w-11 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] transition hover:bg-[color:var(--ui-fill-tertiary)] disabled:cursor-not-allowed disabled:opacity-30"
          aria-label={t('common.undo')}
          title={t('dashboard.undo.title')}
        >
          <Undo2 size={15} aria-hidden />
        </button>
        <span aria-hidden className="h-4 w-px bg-[color:var(--ui-separator)]" />
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className="flex min-h-9 min-w-11 items-center justify-center rounded-full text-[color:var(--ui-text-primary)] transition hover:bg-[color:var(--ui-fill-tertiary)] disabled:cursor-not-allowed disabled:opacity-30"
          aria-label={t('common.redo')}
          title={t('dashboard.redo.title')}
        >
          <Redo2 size={15} aria-hidden />
        </button>
        {onRegenerate ? (
          <>
            <span aria-hidden className="h-4 w-px bg-[color:var(--ui-separator)]" />
            <button
              type="button"
              onClick={onRegenerate}
              className="flex min-h-9 min-w-11 items-center justify-center rounded-full text-[color:var(--ui-accent-text)] transition hover:bg-[color:var(--ui-fill-tertiary)]"
              aria-label={t('home.generator.regenerate')}
              title={t('home.generator.regenerateHint')}
            >
              <Sparkles size={15} aria-hidden />
            </button>
          </>
        ) : null}
      </div>
      <DashboardSaveIndicator status={saveStatus} embedded={embedded} />
      {canOfferSave ? (
        <button
          type="button"
          onClick={onSave}
          disabled={saveBusy}
          className={`${embedded ? 'bg-[color:var(--ui-accent-strong)] text-[color:var(--ui-accent-contrast)]' : 'ui-panel text-[color:var(--ui-accent-text)]'} flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-50`}
          aria-label={t('dashboard.save.now')}
          title={t('dashboard.save.onExit')}
        >
          <Save size={15} aria-hidden />
          <span className="hidden whitespace-nowrap sm:inline">{t('dashboard.save.now')}</span>
        </button>
      ) : null}
      {remoteRevision !== null ? (
        <button
          type="button"
          onClick={onRemoteUpdateClick}
          className={`${embedded ? 'bg-[color:var(--ui-tone-warning-bg)]' : 'ui-panel'} flex min-h-11 items-center gap-2 rounded-full px-3 text-[color:var(--ui-tone-warning-text)] transition hover:brightness-110 active:scale-[0.98]`}
          aria-label={t('dashboard.remoteVersion.aria', { revision: remoteRevision })}
        >
          <TriangleAlert size={15} aria-hidden />
          <span className="hidden whitespace-nowrap text-xs font-semibold sm:inline">
            {t('dashboard.remoteVersion.label', { revision: remoteRevision })}
          </span>
          <span className="text-xs font-semibold sm:hidden">v{remoteRevision}</span>
        </button>
      ) : null}
    </div>
  );
}
