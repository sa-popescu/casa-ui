/**
 * This device's own camera, sent to go2rtc over WebRTC so it can be watched
 * like any camera of the house. The browser makes the offer, the integration
 * hands it to go2rtc for the stream chosen for this device and brings the
 * answer back (casaui/device/camera_offer); the picture then goes straight
 * from the browser to go2rtc. Picture only, no sound.
 */

// go2rtc takes the whole offer at once, so the candidates are gathered first.
const ICE_GATHERING_MS = 2500;
// How long the picture may take to reach go2rtc before the start counts as failed.
const CONNECT_MS = 10_000;
// What the camera sends: enough to see a room, and light enough for a wall
// tablet to encode while it draws the dashboard. 720p at the camera's full
// rate made a tablet's picture stutter and fall seconds behind.
const VIDEO: MediaTrackConstraints = { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 15, max: 20 } };
const MAX_BITRATE = 1_200_000;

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

/**
 * H.264 first where the browser can send it: tablets and phones encode it in
 * hardware, and go2rtc can hand it to every kind of viewer (a viewer that
 * reaches the house through the tunnel plays H.264 only).
 */
export function orderH264First<Codec extends { mimeType: string }>(codecs: readonly Codec[]): Codec[] {
  const isH264 = (codec: Codec) => codec.mimeType.toLowerCase() === 'video/h264';
  return [...codecs.filter(isH264), ...codecs.filter((codec) => !isH264(codec))];
}

function preferH264(transceiver: RTCRtpTransceiver) {
  if (typeof transceiver.setCodecPreferences !== 'function' || typeof RTCRtpSender.getCapabilities !== 'function') return;
  const codecs = RTCRtpSender.getCapabilities('video')?.codecs ?? [];
  if (!codecs.some((codec) => codec.mimeType.toLowerCase() === 'video/h264')) return;
  try {
    transceiver.setCodecPreferences(orderH264First(codecs));
  } catch {
    // The browser keeps its own order.
  }
}

function limitBitrate(sender: RTCRtpSender) {
  try {
    const parameters = sender.getParameters();
    const encoding = parameters.encodings?.[0];
    if (!encoding) return;
    encoding.maxBitrate = MAX_BITRATE;
    void sender.setParameters(parameters).catch(() => undefined);
  } catch {
    // Sent at the browser's own rate.
  }
}

// Resolves once the picture reaches go2rtc; rejects when it cannot.
function connected(connection: RTCPeerConnection) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('The camera could not reach go2rtc.')), CONNECT_MS);
    const check = () => {
      if (connection.connectionState === 'connected') {
        window.clearTimeout(timer);
        resolve();
      } else if (connection.connectionState === 'failed' || connection.connectionState === 'closed') {
        window.clearTimeout(timer);
        reject(new Error('The camera could not reach go2rtc.'));
      }
    };
    connection.addEventListener('connectionstatechange', check);
    check();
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
 * the camera was unplugged). Throws when the camera or go2rtc refuses, or the
 * picture does not reach go2rtc: it resolves only once it does, so "sending"
 * is never said to a viewer before there is something to watch.
 */
export async function publishCamera(exchange: (offer: string) => Promise<string>, onEnded: () => void): Promise<CameraPublisher> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false });
  const connection = new RTCPeerConnection();
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    connection.close();
    stream.getTracks().forEach((track) => track.stop());
  };
  try {
    const transceivers = stream.getTracks().map((track) => {
      // A room, not a slide: frames that keep coming matter more than detail.
      track.contentHint = 'motion';
      return connection.addTransceiver(track, { direction: 'sendonly' });
    });
    transceivers.forEach(preferH264);
    await connection.setLocalDescription(await connection.createOffer());
    await gathered(connection);
    const offer = connection.localDescription?.sdp;
    if (!offer) throw new Error('The browser made no offer.');
    await connection.setRemoteDescription({ type: 'answer', sdp: await exchange(offer) });
    transceivers.forEach((transceiver) => limitBitrate(transceiver.sender));
    await connected(connection);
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
