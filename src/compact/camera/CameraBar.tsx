import { useEffect } from 'react';
import { MonitorOff, Music2 } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaEntityStore } from '../../services/haEntityStore';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { useWallTabletSettings } from '../../services/wallTabletSettings';
import { setBlackScreenMode, useBlackScreenMode } from '../devices/blackScreen';
import { BabyMonitorPlayerStrip } from '../media/BabyMonitorPlayerStrip';
import { closePlayerSheet, openPlayerSheet } from '../media/playerSheet';
import { HaApiProvider } from '../shell/HaApiContext';
import './cameraBar.css';

type CameraBarProps = {
  // The camera view's own connection: it can be drawn without the board.
  store?: HaEntityStore;
  connected: boolean;
  callApi: DashboardHaApiCaller;
  callService: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>;
};

/**
 * The slim bar under a camera's picture (the baby monitor, a device's camera,
 * any camera shown full screen): the music that plays in the house, while
 * something plays and this device wants it there, and the black screen one
 * tap away. It sits under the picture, never over it, in one row. A press on
 * the music (or on "Music" while nothing plays) opens the player over the
 * picture (CameraPlayerSheet), to change the station or where it plays.
 */
export function CameraBar({ store, connected, callApi, callService }: CameraBarProps) {
  const { t } = useI18n();
  const [settings] = useWallTabletSettings();
  const blackMode = useBlackScreenMode();
  // The sheet and the black screen mode belong to the camera: they go when
  // the camera view does.
  useEffect(
    () => () => {
      closePlayerSheet();
      setBlackScreenMode(false);
    },
    [],
  );

  const musicButton = (
    <button type="button" className="cx-camera-bar__button" onClick={openPlayerSheet} data-testid="camera-bar-music">
      <Music2 size={18} aria-hidden="true" />
      <span>{t('camera.player.title')}</span>
    </button>
  );
  return (
    <div className="cx-camera-bar" role="region" aria-label={t('camera.bar.label')} data-testid="camera-bar">
      <div className="cx-camera-bar__player">
        {settings.babyMonitorPlayer ? (
          <HaApiProvider connected={connected} callApi={callApi}>
            <BabyMonitorPlayerStrip
              store={store}
              connected={connected}
              callService={callService}
              onOpen={openPlayerSheet}
              fallback={musicButton}
            />
          </HaApiProvider>
        ) : (
          musicButton
        )}
      </div>
      <button
        type="button"
        className="cx-camera-bar__button cx-camera-bar__black"
        onClick={() => setBlackScreenMode(!blackMode)}
        aria-pressed={blackMode}
        aria-label={t('devices.command.black')}
        title={t(blackMode ? 'camera.bar.blackOnHint' : 'camera.bar.blackHint')}
        data-testid="camera-bar-black"
      >
        <MonitorOff size={18} aria-hidden="true" />
        <span className="cx-camera-bar__black-label">{t(blackMode ? 'camera.bar.blackOn' : 'devices.command.black')}</span>
      </button>
    </div>
  );
}
