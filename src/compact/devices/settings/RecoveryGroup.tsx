// The "recovers by itself" group of a device's page: the switch for reloading
// itself after a lost connection, and a reload asked from here.
import { RotateCw } from 'lucide-react';
import { Switch } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import type { DeviceAgentValue } from '../agent/agentTypes';
import { Group, Row } from '../deviceSettingsUi';

export function RecoveryGroup({
  isThis,
  agent,
  device,
  onReload,
  onRecovery,
}: {
  isThis: boolean;
  agent: DeviceAgentValue;
  device: DeviceInfo;
  onReload: () => void;
  onRecovery: (enabled: boolean) => void;
}) {
  const { t } = useI18n();
  const online = device.online;
  return (
    <Group title={t('equipment.recovery.title')}>
      {isThis ? (
        <Row
          title={t('equipment.recovery.toggle')}
          description={t('equipment.recovery.hint')}
          control={<Switch checked={agent.recovery} onChange={agent.setRecovery} label={t('equipment.recovery.toggle')} />}
        />
      ) : (
        // Another screen says whether it reloads itself (1.8.0 and later) and
        // takes the switch from here while it is connected.
        <Row
          title={t('equipment.recovery.toggle')}
          description={t(online && device.recovery !== null ? 'equipment.recovery.remoteHint' : 'equipment.recovery.remoteUnknown')}
          control={
            online && device.recovery !== null ? (
              <Switch checked={device.recovery} onChange={onRecovery} label={t('equipment.recovery.toggle')} />
            ) : null
          }
        />
      )}
      {online && !isThis ? (
        <li className="flex flex-wrap items-center gap-2 px-4 py-3">
          <button type="button" className="ui-button" onClick={onReload}>
            <RotateCw size={15} aria-hidden="true" />
            {t('devices.command.reload')}
          </button>
          <span className="cx-eq-muted">{t('equipment.recovery.reloadHint')}</span>
        </li>
      ) : null}
    </Group>
  );
}
