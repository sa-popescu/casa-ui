import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, BellRing, Car, Footprints, Image as ImageIcon, PawPrint, Play, ScanEye, User, type LucideIcon } from 'lucide-react';
import CameraPtzJoystick, { type CameraPtzDirection } from '../../components/camera/CameraPtzJoystick';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { HaApiCaller } from '../../services/haHistory';
import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { MockEntityStateMap } from '../../types/ha';
import { cameraEventsSignature, findCameraEventSources, type CameraEvent, type CameraEventKind } from './cameraEvents';
import { findCameraPtzButtons, hasPtzButtons, ptzButtonPresses } from './cameraModel';
import { DetailSection } from './DetailParts';
import { useMomentLabel } from './SecurityActivity';
import { LogList, LogNote, type LogRow } from './SecurityParts';
import { useCameraEvents } from './useCameraEvents';
import './security.css';

// Pan and tilt, and the camera's own buttons, go back to MainBoard.
export type CameraCommands = {
  // Home Assistant has a pan and tilt service for this camera (ONVIF).
  supportsPtzService?: boolean;
  onPtzMove?: (direction: CameraPtzDirection) => void;
  onPtzStop?: () => void;
  // Presses a button of the camera's device: the direction buttons of
  // integrations that have no pan and tilt service (Tapo).
  onPressButton?: (entityId: string) => void;
};

// Pan and tilt. With a service the camera moves while an arrow is held; with
// direction buttons every press moves it one step, as the camera's own app does.
export function CameraPtzSection({
  entityId,
  states,
  entityRegistry,
  commands,
}: {
  entityId: string;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  commands?: CameraCommands;
}) {
  const { t } = useI18n();
  const buttons = useMemo(() => findCameraPtzButtons({ entityId, entityRegistry, states }), [entityId, entityRegistry, states]);
  const [active, setActive] = useState<CameraPtzDirection | null>(null);
  const mode = hasPtzButtons(buttons) && commands?.onPressButton
    ? 'buttons'
    : commands?.supportsPtzService && commands.onPtzMove && commands.onPtzStop
      ? 'service'
      : null;
  const moving = useRef(false);
  const stopRef = useRef(commands?.onPtzStop);
  stopRef.current = commands?.onPtzStop;

  // The sheet closing mid-move must not leave the camera turning.
  useEffect(() => () => {
    if (moving.current) stopRef.current?.();
  }, []);

  if (!mode) return null;

  const start = (direction: CameraPtzDirection) => {
    setActive(direction);
    if (mode === 'buttons') {
      for (const button of ptzButtonPresses(direction, buttons)) commands?.onPressButton?.(button);
      return;
    }
    moving.current = true;
    commands?.onPtzMove?.(direction);
  };
  const stop = () => {
    setActive(null);
    if (mode === 'service' && moving.current) {
      moving.current = false;
      commands?.onPtzStop?.();
    }
  };

  return (
    <DetailSection title={t('detail.camera.ptz')}>
      <div className="cx-sec-ptz">
        <CameraPtzJoystick activeDirection={active} onDirectionStart={start} onDirectionStop={stop} />
      </div>
      <p className="cx-sec-note">{mode === 'buttons' ? t('detail.camera.ptzStepHint') : t('detail.camera.ptzHoldHint')}</p>
    </DetailSection>
  );
}

const EVENT_LOOKS: Record<Exclude<CameraEventKind, 'other'>, { labelKey: TranslationKey; icon: LucideIcon }> = {
  motion: { labelKey: 'detail.camera.event.motion', icon: Footprints },
  person: { labelKey: 'detail.camera.event.person', icon: User },
  vehicle: { labelKey: 'detail.camera.event.vehicle', icon: Car },
  animal: { labelKey: 'detail.camera.event.animal', icon: PawPrint },
  sound: { labelKey: 'detail.camera.event.sound', icon: AudioLines },
  doorbell: { labelKey: 'detail.camera.event.doorbell', icon: BellRing },
};

export type CameraPlayback = { eventId: string; kind: 'clip' | 'image'; url: string; time: string };

// What the camera's sensors noticed in the last 24 hours. An event that
// carries a clip or a picture (Frigate, UniFi Protect) plays it in the frame
// above; Tapo and most cameras only say when.
export function CameraEventsSection({
  entityId,
  states,
  entityRegistry,
  callApi,
  playingId,
  onPlay,
}: {
  entityId: string;
  states: MockEntityStateMap;
  entityRegistry: HaEntityRegistryEntry[];
  callApi?: HaApiCaller;
  playingId?: string;
  onPlay: (playback: CameraPlayback) => void;
}) {
  const { t } = useI18n();
  const moment = useMomentLabel();
  const sources = useMemo(() => findCameraEventSources({ entityId, entityRegistry, states }), [entityId, entityRegistry, states]);
  const signature = cameraEventsSignature(sources, states);
  const { status, events } = useCameraEvents({ enabled: true, callApi, sources, signature });

  if (sources.length === 0 || !callApi) return null;
  const title = t('detail.camera.events');

  const rowFor = (event: CameraEvent): LogRow => {
    const look = event.kind === 'other' ? null : EVENT_LOOKS[event.kind];
    const time = moment(event.timestampMs);
    const media = event.clipUrl
      ? { kind: 'clip' as const, url: event.clipUrl, icon: Play, labelKey: 'detail.camera.playClip' as const }
      : event.imageUrl
        ? { kind: 'image' as const, url: event.imageUrl, icon: ImageIcon, labelKey: 'detail.camera.showImage' as const }
        : null;
    return {
      id: event.id,
      icon: look?.icon ?? ScanEye,
      title: look ? t(look.labelKey) : event.label,
      meta: time,
      action: media
        ? {
            icon: media.icon,
            label: t(media.labelKey, { time }),
            pressed: playingId === event.id,
            onClick: () => onPlay({ eventId: event.id, kind: media.kind, url: media.url, time }),
          }
        : undefined,
    };
  };

  return (
    <DetailSection title={title}>
      {events.length > 0 ? (
        <LogList rows={events.map(rowFor)} label={title} />
      ) : (
        <LogNote>
          {status === 'unavailable'
            ? t('detail.camera.eventsFailed')
            : status === 'empty'
              ? t('detail.camera.eventsEmpty')
              : t('detail.camera.eventsLoading')}
        </LogNote>
      )}
    </DetailSection>
  );
}
