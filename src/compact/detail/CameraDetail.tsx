import { useEffect, useState } from 'react';
import { CameraOff, RefreshCw, Video } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { HaApiCaller } from '../../services/haHistory';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import { CameraEventsSection, CameraPtzSection, type CameraCommands, type CameraPlayback } from './CameraExtras';
import { describeCameraView } from './cameraModel';
import './security.css';

export type { CameraCommands } from './CameraExtras';

// While live video cannot play, the still frame is fetched again this often.
export const CAMERA_SNAPSHOT_REFRESH_MS = 10_000;

function withRefreshKey(url: string | undefined, key: number) {
  if (!url || key === 0) return url;
  return `${url}${url.includes('?') ? '&' : '?'}_=${key}`;
}

function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

// The camera's picture, only while the sheet is open: live video from Home
// Assistant's camera proxy, falling back to a still frame refreshed every few
// seconds. Nothing streams once the sheet closes or the page is hidden, since
// the image element goes away with it. Below it, pan and tilt when the camera
// moves, and what it detected in the last 24 hours.
export function CameraDetail({
  widget,
  entity,
  name,
  states,
  entityRegistry,
  commands,
  callApi,
}: {
  widget: Widget;
  entity: MockEntityState | undefined;
  name: string;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  commands?: CameraCommands;
  // Reads the recent events from Home Assistant's recorder.
  callApi?: HaApiCaller;
}) {
  const { t } = useI18n();
  const view = describeCameraView(widget, entity, t);
  const pageVisible = usePageVisible();
  const [wantsLive, setWantsLive] = useState(true);
  const [streamFailed, setStreamFailed] = useState(false);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  // An event's clip or picture shown in place of the live view.
  const [playback, setPlayback] = useState<CameraPlayback | null>(null);
  const [playbackFailed, setPlaybackFailed] = useState(false);

  // A new token arrives every few minutes; a new address is worth a new try.
  useEffect(() => setStreamFailed(false), [view.streamUrl]);
  useEffect(() => setSnapshotFailed(false), [view.snapshotUrl]);
  useEffect(() => setPlaybackFailed(false), [playback?.url]);

  const showStream = !playback && wantsLive && pageVisible && !streamFailed && Boolean(view.streamUrl);
  const autoRefresh = !playback && wantsLive && pageVisible && !showStream && Boolean(view.snapshotUrl);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = window.setInterval(() => {
      setSnapshotFailed(false);
      setRefreshKey(Date.now());
    }, CAMERA_SNAPSHOT_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh]);

  const liveSource = showStream ? view.streamUrl : snapshotFailed ? undefined : withRefreshKey(view.snapshotUrl, refreshKey);
  const source = playback ? (playbackFailed ? undefined : playback.url) : liveSource;
  const emptyText = playback
    ? t('detail.camera.clipFailed')
    : view.status === 'unavailable'
      ? t('detail.camera.unavailable')
      : view.status === 'off'
        ? t('detail.camera.off')
        : t('detail.camera.noImage');
  const badge = playback
    ? t('detail.camera.eventBadge', { time: playback.time })
    : !source
      ? null
      : showStream
        ? t('detail.camera.live')
        : wantsLive
          ? t('detail.camera.snapshot')
          : t('detail.camera.paused');

  return (
    <>
      <div className="cx-sec-camera" data-testid="camera-view">
        {source && playback?.kind === 'clip' ? (
          <video
            key={source}
            className="cx-sec-camera__image"
            src={source}
            aria-label={t('detail.camera.eventBadge', { time: playback.time })}
            controls
            autoPlay
            muted
            playsInline
            onError={() => setPlaybackFailed(true)}
          />
        ) : source ? (
          <img
            key={playback ? 'event' : showStream ? 'stream' : 'snapshot'}
            className="cx-sec-camera__image"
            src={source}
            alt={t('detail.camera.imageAlt', { name })}
            onError={() => {
              if (playback) setPlaybackFailed(true);
              else if (showStream) setStreamFailed(true);
              else setSnapshotFailed(true);
            }}
          />
        ) : (
          <div className="cx-sec-camera__empty">
            <CameraOff size={28} aria-hidden="true" />
            <span>{emptyText}</span>
          </div>
        )}
        {badge ? (
          <span className="cx-sec-camera__badge" data-live={showStream ? '' : undefined}>
            {showStream ? <span className="cx-sec-camera__dot" aria-hidden="true" /> : null}
            {badge}
          </span>
        ) : null}
      </div>

      {playback ? (
        <button type="button" className="cx-secondary-button" onClick={() => setPlayback(null)}>
          <Video size={16} aria-hidden="true" />
          {t('detail.camera.backToLive')}
        </button>
      ) : view.status === 'available' ? (
        <div className="cx-button-row">
          <button
            type="button"
            className="cx-secondary-button cx-sec-toggle"
            aria-pressed={wantsLive}
            onClick={() => setWantsLive((current) => !current)}
          >
            <Video size={16} aria-hidden="true" />
            {t('detail.camera.liveView')}
          </button>
          {!showStream ? (
            <button
              type="button"
              className="cx-secondary-button"
              onClick={() => {
                setSnapshotFailed(false);
                setRefreshKey(Date.now());
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('detail.camera.refresh')}
            </button>
          ) : null}
        </div>
      ) : null}

      {view.status === 'available' ? (
        <CameraPtzSection entityId={widget.entityId} states={states} entityRegistry={entityRegistry} commands={commands} />
      ) : null}

      <CameraEventsSection
        entityId={widget.entityId}
        states={states}
        entityRegistry={entityRegistry}
        callApi={callApi}
        playingId={playback?.eventId}
        onPlay={(next) => setPlayback((current) => (current?.eventId === next.eventId ? null : next))}
      />
    </>
  );
}
