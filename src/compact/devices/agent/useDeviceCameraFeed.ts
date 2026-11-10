// This device's camera, sent while someone watches it from another device.
import { useCallback, useRef, useState, type RefObject } from 'react';
import { DEVICE_CAMERA_OFFER_TYPE, parseCameraAnswer, type DeviceCameraState } from '../../../services/deviceProtocol';
import { publishCamera, type CameraPublisher } from '../deviceCamera';
import type { DeviceIdentity } from '../deviceIdentity';
import type { AgentAsk } from './agentTypes';

// The camera sends while someone watches: whoever watches asks again every
// minute, and without a new request it stops after this long.
const CAMERA_KEEP_MS = 150_000;

type DeviceCameraFeedSources = {
  ask: AgentAsk;
  report: () => void;
  identityRef: RefObject<DeviceIdentity>;
  cameraStateRef: RefObject<DeviceCameraState>;
};

export function useDeviceCameraFeed({ ask, report, identityRef, cameraStateRef }: DeviceCameraFeedSources) {
  const cameraRef = useRef<CameraPublisher | null>(null);
  const cameraTimer = useRef<number | null>(null);
  const cameraStarting = useRef(false);
  // Drawn on the screen for as long as the camera sends.
  const [cameraLive, setCameraLive] = useState(false);

  const stopCamera = useCallback(
    (state: DeviceCameraState = 'off') => {
      if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
      cameraTimer.current = null;
      cameraRef.current?.stop();
      cameraRef.current = null;
      cameraStateRef.current = state;
      setCameraLive(false);
      report();
    },
    [cameraStateRef, report],
  );

  // Asked for by someone who watches. Obeyed only where this device's owner
  // allowed it; every new request keeps the camera on a while longer.
  const startCamera = useCallback(() => {
    const current = identityRef.current;
    if (!current.enabled || !current.camera) return;
    if (cameraTimer.current !== null) window.clearTimeout(cameraTimer.current);
    cameraTimer.current = window.setTimeout(() => stopCamera(), CAMERA_KEEP_MS);
    if (cameraRef.current || cameraStarting.current) return;
    cameraStarting.current = true;
    const exchange = async (offer: string) => {
      const answer = parseCameraAnswer(await ask({ type: DEVICE_CAMERA_OFFER_TYPE, device_id: current.id, sdp: offer }));
      if (!answer) throw new Error('go2rtc gave no answer.');
      return answer;
    };
    publishCamera(exchange, () => stopCamera()).then(
      (publisher) => {
        cameraStarting.current = false;
        // Stopped, or forbidden, while it was starting.
        if (cameraTimer.current === null || !identityRef.current.camera) {
          publisher.stop();
          return;
        }
        cameraRef.current = publisher;
        cameraStateRef.current = 'live';
        setCameraLive(true);
        report();
      },
      (error: unknown) => {
        cameraStarting.current = false;
        const refused = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'NotFoundError');
        stopCamera(refused ? 'blocked' : 'off');
      },
    );
  }, [ask, cameraStateRef, identityRef, report, stopCamera]);

  return { cameraLive, startCamera, stopCamera, cameraRef, cameraTimer };
}
