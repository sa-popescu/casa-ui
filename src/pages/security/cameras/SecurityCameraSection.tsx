/**
 * The cameras of the Security page: a few previews on the overview, or all of
 * them when drawn as a page of its own.
 */
import { ChevronRight, Lock, SlidersHorizontal } from 'lucide-react';
import NestedPageHeader from '../../../components/ui/NestedPageHeader';
import { CameraCardView } from '../../../components/widgets/CameraCardView';
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { SecurityCameraEntry } from '../securityTypes';
import { MAX_CAMERAS_ON_DASHBOARD, SECURITY_CAMERA_PREVIEW_REFRESH_MS } from './securityCameraModel';

export function SecurityCameraSection({
  cameras,
  previewLimit = MAX_CAMERAS_ON_DASHBOARD,
  isDedicatedPage = false,
  isEditMode = false,
  selectedCount = 0,
  totalCount = 0,
  onOpenSelector,
  onOpenAll,
  onOpenCamera,
  onBackToOverview,
}: {
  cameras: SecurityCameraEntry[];
  previewLimit?: number;
  isDedicatedPage?: boolean;
  isEditMode?: boolean;
  selectedCount?: number;
  totalCount?: number;
  onOpenSelector?: () => void;
  onOpenAll?: () => void;
  onOpenCamera?: (entityId: string) => void;
  onBackToOverview?: () => void;
}) {
  const { t } = useI18n();
  const visibleCameras = isDedicatedPage ? cameras : cameras.slice(0, previewLimit);
  const hiddenCount = Math.max(0, cameras.length - visibleCameras.length);

  return (
    <section
      className={cn(
        'dashboard-content-surface',
        isDedicatedPage ? 'min-h-full rounded-none border-0 bg-transparent' : 'rounded-xl p-4 sm:rounded-xl sm:p-6',
      )}
    >
      {isDedicatedPage ? (
        <NestedPageHeader
          title={t('security.cameras.title')}
          subtitle={t('security.cameras.pageSubtitle')}
          // The page of all cameras is always given a way back; only the
          // overview's section, which draws no header, leaves it out.
          onBack={onBackToOverview!}
          trailing={<span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">{cameras.length}</span>}
        />
      ) : (
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {isEditMode ? (
            <>
              <h3 className="inline-flex items-center gap-2 text-left text-xl font-semibold text-[color:var(--ui-text-primary)]">
                {t('security.cameras.title')}
                <Lock className="h-4 w-4 text-[color:var(--ui-text-tertiary)]" />
              </h3>
              <p className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">{t('security.cameras.subtitle')}</p>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenAll}
              className="inline-flex min-h-11 items-center gap-1 text-left text-xl font-semibold text-[color:var(--ui-text-primary)] transition-colors hover:text-[color:var(--ui-text-secondary)]"
            >
              {t('security.cameras.title')}
              <ChevronRight className="h-4 w-4 text-[color:var(--ui-text-secondary)]" />
            </button>
          )}
          {!isEditMode ? <p className="mt-1 truncate text-xs text-[color:var(--ui-text-secondary)]">{t('security.cameras.subtitle')}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span className="inline-flex shrink-0 rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ui-text-secondary)]">
            {isEditMode ? `${selectedCount}/${totalCount}` : cameras.length}
          </span>
          {isEditMode ? (
            <button
              type="button"
              onClick={onOpenSelector}
              className="ui-button min-h-11 px-3 text-xs font-semibold"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {t('security.action.select')}
            </button>
          ) : null}
          {hiddenCount > 0 ? (
            <button
              type="button"
              onClick={isEditMode ? onOpenSelector : onOpenAll}
              className="ui-button min-h-11 px-3 text-xs font-semibold"
            >
              {isEditMode
                ? t('security.cameras.excluded', { count: hiddenCount })
                : t('security.cameras.more', { count: hiddenCount })}
            </button>
          ) : null}
        </div>
      </div>
      )}

      <div className={cn('pr-0 sm:pr-1 custom-scrollbar', isDedicatedPage ? 'overflow-visible px-4 py-5 pb-[calc(var(--app-safe-bottom)+1.25rem)] sm:px-8 sm:py-6' : 'mt-4 max-h-none overflow-visible sm:max-h-[28rem] sm:overflow-y-auto')}>
        {visibleCameras.length > 0 ? (
          <div
            className={cn(
              'grid grid-cols-2 gap-3',
              isDedicatedPage && 'lg:grid-cols-3 2xl:grid-cols-4',
            )}
          >
            {visibleCameras.map((camera) => (
              <div
                key={camera.entityId}
                className="aspect-video min-w-0 overflow-hidden rounded-xl"
              >
                <CameraCardView
                  model={camera.model}
                  layoutVariant="compact"
                  isSelected={false}
                  isEditMode={isEditMode}
                  onOpen={!isEditMode && onOpenCamera ? () => onOpenCamera(camera.entityId) : undefined}
                  preferStream={false}
                  snapshotRefreshIntervalMs={SECURITY_CAMERA_PREVIEW_REFRESH_MS}
                  imageLoading="lazy"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="dashboard-content-surface-soft rounded-xl px-4 py-3 text-sm text-[color:var(--ui-text-secondary)]">
            {t('security.cameras.empty')}
          </div>
        )}
      </div>
    </section>
  );
}
