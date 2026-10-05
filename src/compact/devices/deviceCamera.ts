/**
 * This device's own camera, sent to go2rtc over WebRTC so it can be watched
 * like any camera of the house. The browser makes the offer, the integration
 * hands it to go2rtc for the stream chosen for this device and brings the
 * answer back (casaui/device/camera_offer); the picture then goes straight
 * from the browser to go2rtc. Picture only, no sound.
 */

// go2rtc takes the whole offer at once, so the candidates are gathered first.
const ICE_GATHERING_MS = 2500;

export type CameraPublisher = { stop: () => void };

function gathered(connection: RTCPeerConnection) {
  return new Promise<void>((resolve) => {
    if (connection.iceGatheringState === 'complete') {
      resolve();
      return;
    }
    const timer = window.setTimeout(resolve, ICE_GATHERING_MS);
    connection.addEventListener('icegatheringstatechange', () => {
      if (connection.iceGatheringState !== 'complete') return;
      window.clearTimeout(timer);
      resolve();
    });
  });
}

export function canUseCamera() {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof RTCPeerConnection === 'function';
}

/** The browser's own question ("allow the camera?"), asked once; the camera is released at once. */
export async function askCameraPermission(): Promise<boolean> {
  if (!canUseCamera()) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    stream.getTracks().forEach((track) => track.stop());
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts sending the camera. `exchange` trades the offer for go2rtc's answer;
 * `onEnded` is told when the sending stops by itself (the connection failed,
 * the camera was unplugged). Throws when the camera or go2rtc refuses.
 */
export async function publishCamera(exchange: (offer: string) => Promise<string>, onEnded: () => void): Promise<CameraPublisher> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  const connection = new RTCPeerConnection();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    connection.close();
    stream.getTracks().forEach((track) => track.stop());
  };
  try {
    stream.getTracks().forEach((track) => connection.addTransceiver(track, { direction: 'sendonly' }));
    await connection.setLocalDescription(await connection.createOffer());
    await gathered(connection);
    const offer = connection.localDescription?.sdp;
    if (!offer) throw new Error('The browser made no offer.');
    await connection.setRemoteDescription({ type: 'answer', sdp: await exchange(offer) });
  } catch (error) {
    stop();
    throw error;
  }
  const ended = () => {
    if (stopped) return;
    stop();
    onEnded();
  };
  connection.addEventListener('connectionstatechange', () => {
    if (connection.connectionState === 'failed' || connection.connectionState === 'closed') ended();
  });
  stream.getTracks().forEach((track) => track.addEventListener('ended', ended));
  return { stop };
}
