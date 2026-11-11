// The "sound" group of a device's page: its volume and mute, and what it
// plays, through its media player in Home Assistant.
import { Pause, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import type { DeviceAgentValue } from '../agent/agentTypes';
import { CommitSlider, Group, Row } from '../deviceSettingsUi';

export function SoundGroup({ device, agent, onChanged }: { device: DeviceInfo; agent: DeviceAgentValue; onChanged: () => void }) {
  const { t } = useI18n();
  const entityId = device.entityId;
  // Its sound goes through its media player in Home Assistant.
  if (!entityId || device.volume === null) return null;
  const run = (work: () => void) => {
    work();
    onChanged();
  };
  const MuteIcon = device.muted ? Volume2 : VolumeX;
  return (
    <Group title={t('devices.section.sound')}>
      <Row
        stacked
        title={t('devices.volume')}
        control={
          <>
            <CommitSlider
              label={t('devices.volume')}
              value={Math.round(device.volume * 100)}
              maximum={100}
              step={5}
              onCommit={(level) => run(() => agent.setVolume(entityId, level / 100))}
            />
            <button
              type="button"
              className="ui-button"
              aria-pressed={device.muted}
              data-testid="device-mute"
              onClick={() => run(() => agent.setMuted(entityId, !device.muted))}
            >
              <MuteIcon size={15} aria-hidden="true" />
              {t(device.muted ? 'devices.unmute' : 'devices.mute')}
            </button>
          </>
        }
      />
      {device.playback && device.playback !== 'idle' ? (
        <Row
          stacked
          title={t('devices.playback.title')}
          description={device.title ?? undefined}
          control={
            <>
              {device.playback === 'playing' ? (
                <button type="button" className="ui-button" onClick={() => run(() => agent.controlPlayback(entityId, 'media_pause'))}>
                  <Pause size={15} aria-hidden="true" />
                  {t('devices.playback.pause')}
                </button>
              ) : (
                <button type="button" className="ui-button" onClick={() => run(() => agent.controlPlayback(entityId, 'media_play'))}>
                  <Play size={15} aria-hidden="true" />
                  {t('devices.playback.resume')}
                </button>
              )}
              <button type="button" className="ui-button" onClick={() => run(() => agent.controlPlayback(entityId, 'media_stop'))}>
                <Square size={15} aria-hidden="true" />
                {t('devices.playback.stop')}
              </button>
            </>
          }
        />
      ) : null}
    </Group>
  );
}
