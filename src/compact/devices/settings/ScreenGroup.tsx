// The "screen" group of a device's page: wake, sleep and black, how far it is
// dimmed, and the lock that makes it ignore touches for a while.
import { Lock, LockOpen, Moon, Square, Sun, SunDim } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { DEVICE_MAX_DIM, type DeviceInfo } from '../../../services/deviceProtocol';
import { CommitSlider, Group, Row } from '../deviceSettingsUi';
import type { CommandSender } from './commandSender';

// For how long a device can be asked to ignore touches, in seconds.
const LOCK_SECONDS = [30, 60, 300] as const;
const DIM_STEP = 10;

export function ScreenGroup({ device, onCommand }: { device: DeviceInfo; onCommand: CommandSender }) {
  const { t } = useI18n();
  const asleep = device.screen === 'screensaver' || device.screen === 'black';
  return (
    <Group title={t('devices.section.screen')}>
      <Row
        stacked
        title={t('devices.screen.title')}
        description={t('devices.command.blackHint')}
        control={
          <>
            {asleep ? (
              <button type="button" className="ui-button" onClick={() => onCommand({ command: 'wake' })}>
                <Sun size={15} aria-hidden="true" />
                {t('devices.command.wake')}
              </button>
            ) : null}
            {device.screen !== 'screensaver' ? (
              <button type="button" className="ui-button" onClick={() => onCommand({ command: 'sleep' })}>
                <Moon size={15} aria-hidden="true" />
                {t('devices.command.sleep')}
              </button>
            ) : null}
            {device.screen !== 'black' ? (
              <button type="button" className="ui-button" data-testid="device-black" onClick={() => onCommand({ command: 'black' })}>
                <Square size={15} aria-hidden="true" />
                {t('devices.command.black')}
              </button>
            ) : null}
          </>
        }
      />
      <Row
        stacked
        title={t('devices.dim')}
        description={t('devices.dimHint')}
        control={
          <>
            <SunDim size={16} className="shrink-0 text-[color:var(--ui-text-secondary)]" aria-hidden="true" />
            <CommitSlider
              label={t('devices.dim')}
              value={device.dim}
              maximum={DEVICE_MAX_DIM}
              step={DIM_STEP}
              onCommit={(level) => onCommand({ command: 'dim', level })}
            />
          </>
        }
      />
      <Row
        stacked
        title={t('devices.lock')}
        description={t('devices.lockHint')}
        control={
          device.locked ? (
            <button type="button" className="ui-button" onClick={() => onCommand({ command: 'unlock' })}>
              <LockOpen size={15} aria-hidden="true" />
              {t('devices.command.unlock')}
            </button>
          ) : (
            LOCK_SECONDS.map((seconds) => (
              <button key={seconds} type="button" className="ui-button" onClick={() => onCommand({ command: 'lock', seconds })}>
                <Lock size={15} aria-hidden="true" />
                {t(`devices.lock.${seconds}`)}
              </button>
            ))
          )
        }
      />
    </Group>
  );
}
