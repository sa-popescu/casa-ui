// The window shown while a total reset runs: the current stage, what it
// does, and a progress bar. It cannot be closed by hand.

import type { DashboardResetStage } from '../../../services/dashboardReset';
import { useI18n } from '../../../i18n/I18nProvider';
import GlassLoader from '../../ui/GlassLoader';
import GlassModal from '../../ui/GlassModal';

export function ResetProgressModal({
  resetStage,
}: {
  resetStage: DashboardResetStage | null;
}) {
  const { t } = useI18n();

  const resetProgress = resetStage === 'preparing'
    ? 8
    : resetStage === 'publishing_reset'
      ? 20
      : resetStage === 'clearing_history'
        ? 35
      : resetStage === 'clearing_shared_configuration'
        ? 52
        : resetStage === 'verifying_server'
          ? 68
          : resetStage === 'finalizing_reset'
            ? 80
          : resetStage === 'clearing_device'
            ? 91
            : 100;
  const resetCopy: Record<DashboardResetStage, { label: string; description: string }> = {
    preparing: {
      label: t('settings.backup.reset.preparing'),
      description: t('settings.backup.reset.preparingDescription'),
    },
    publishing_reset: {
      label: t('settings.backup.reset.publishing'),
      description: t('settings.backup.reset.publishingDescription'),
    },
    clearing_history: {
      label: t('settings.backup.reset.history'),
      description: t('settings.backup.reset.historyDescription'),
    },
    clearing_shared_configuration: {
      label: t('settings.backup.reset.shared'),
      description: t('settings.backup.reset.sharedDescription'),
    },
    verifying_server: {
      label: t('settings.backup.reset.verifying'),
      description: t('settings.backup.reset.verifyingDescription'),
    },
    finalizing_reset: {
      label: t('settings.backup.reset.finalizing'),
      description: t('settings.backup.reset.finalizingDescription'),
    },
    clearing_device: {
      label: t('settings.backup.reset.device'),
      description: t('settings.backup.reset.deviceDescription'),
    },
    restarting: {
      label: t('settings.backup.reset.complete'),
      description: t('settings.backup.reset.completeDescription'),
    },
  };

  return (
    <GlassModal
      isOpen={resetStage !== null}
      onClose={() => undefined}
      eyebrow={t('settings.backup.totalReset')}
      title={t('settings.backup.resetting')}
      description={t('settings.backup.doNotClose')}
      variant="responsive"
      size="sm"
      dismissible={false}
      showCloseButton={false}
      zIndex={300}
    >
      {resetStage ? (
        <div className="flex min-h-[15rem] flex-col items-center justify-center px-2 py-6 text-center">
          <GlassLoader
            size="lg"
            label={resetCopy[resetStage].label}
            description={resetCopy[resetStage].description}
          />
          <div
            className="mt-7 h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--ui-fill-tertiary)]"
            role="progressbar"
            aria-label={t('settings.backup.resetProgress')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={resetProgress}
          >
            <div
              className="h-full rounded-full bg-[color:var(--ui-accent)] transition-[width] duration-500 ease-out"
              style={{ width: `${resetProgress}%` }}
            />
          </div>
          <p className="mt-3 text-xs font-medium text-[color:var(--ui-text-tertiary)]">
            {resetProgress}%
          </p>
        </div>
      ) : null}
    </GlassModal>
  );
}
