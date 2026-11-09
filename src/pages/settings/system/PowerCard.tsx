// The System page's power card: restart Home Assistant, restart or shut down
// the host, each behind a second tap, and only the ones this person may use.

import type React from 'react';
import { AlertTriangle, Power, RotateCcw, Server } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { BentoCard } from './parts/BentoCard';
import { DangerButton } from './parts/DangerButton';

export function PowerCard({
  canRestartHomeAssistant,
  canMaintainSystem,
  disabled,
  headerRight,
  onRestartServer,
  onRebootHost,
  onShutdownHost,
}: {
  canRestartHomeAssistant: boolean;
  canMaintainSystem: boolean;
  disabled: boolean;
  headerRight: React.ReactNode;
  onRestartServer: () => void;
  onRebootHost: () => void;
  onShutdownHost: () => void;
}) {
  const { t } = useI18n();
  return (
    <BentoCard
      icon={AlertTriangle}
      title={t('settings.system.power')}
      subtitle={t('settings.system.powerSubtitle')}
      className="sm:col-span-2 lg:col-span-6"
      headerRight={headerRight}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {canRestartHomeAssistant ? (
          <DangerButton
            icon={RotateCcw}
            label={t('settings.system.restartHa')}
            hint={t('settings.system.restartHaHint')}
            disabled={disabled}
            onConfirm={onRestartServer}
          />
        ) : null}
        {canMaintainSystem ? (
          <>
            <DangerButton
              icon={Server}
              label={t('settings.system.restartHost')}
              hint={t('settings.system.restartHostHint')}
              disabled={disabled}
              onConfirm={onRebootHost}
            />
            <DangerButton
              icon={Power}
              label={t('settings.system.shutdown')}
              hint={t('settings.system.shutdownHint')}
              disabled={disabled}
              onConfirm={onShutdownHost}
            />
          </>
        ) : null}
      </div>
    </BentoCard>
  );
}
