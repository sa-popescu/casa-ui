import type { HaEntityRegistryEntry } from '../../services/haRegistryPresentation';
import type { Widget } from '../../types/dashboardModels';
import type { MockEntityState, MockEntityStateMap } from '../../types/ha';
import { buildCameraCardModel, type Translate } from '../../components/widgets/cameraCardModel';

export type CameraView = {
  status: 'available' | 'off' | 'unavailable';
  // A still frame, refreshed while no live video plays.
  snapshotUrl?: string;
  // Motion JPEG from Home Assistant's camera proxy, for as long as the sheet
  // shows it.
  streamUrl?: string;
  isRecording: boolean;
};

const PROXY_PATH = '/api/camera_proxy/';
const STREAM_PATH = '/api/camera_proxy_stream/';

// Home Assistant signs the snapshot URL it publishes (entity_picture) with the
// camera's own short-lived token, and the same token opens the live proxy. The
// live URL is that snapshot URL on the stream path, which is what Home
// Assistant's own camera view plays. Without a signed snapshot there is only
// the unsigned stream path the camera cards already try.
export function liveStreamUrl(snapshotUrl: string | undefined, fallback: string | undefined) {
  if (snapshotUrl?.includes(PROXY_PATH) && /[?&]token=/.test(snapshotUrl)) {
    return snapshotUrl.replace(PROXY_PATH, STREAM_PATH);
  }
  return fallback;
}

// The camera card's own model decides the URLs and the state; this only says
// what the detail can show.
export function describeCameraView(widget: Widget, entity: MockEntityState | undefined, t: Translate): CameraView {
  const model = buildCameraCardModel(widget, entity, t);
  const status = !model.isAvailable ? 'unavailable' : model.state === 'off' ? 'off' : 'available';
  return {
    status,
    snapshotUrl: status === 'available' ? model.imageUrl : undefined,
    streamUrl: status === 'available' ? liveStreamUrl(model.imageUrl, model.streamUrl) : undefined,
    isRecording: model.isRecording,
  };
}

function fold(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_-]+/g, ' ');
}

// In the order the detail lists them: what people change most comes first,
// so the other detections are the ones a short list leaves out.
const KIND_ORDER = ['privacy', 'motion', 'person', 'recording', 'floodlight', 'nightVision', 'preset', 'detection'] as const;
type CameraControlKind = (typeof KIND_ORDER)[number];
type CameraControl = { entityId: string; label: string };

// Names cameras give these controls across integrations (Tapo, Reolink,
// UniFi Protect, Frigate): "Privacy mode", "Motion detection", "Person
// detection", "Detect", "Record to SD card", "Night vision", "Move to preset".
function controlKind(item: CameraControl): CameraControlKind | null {
  const text = ` ${fold(`${item.entityId.split('.')[1] ?? ''} ${item.label}`)} `;
  // Alarm triggers, sensitivities, zones and tracking are settings about
  // these, not the controls themselves.
  if (/ (alarm|siren|sensitivity|zones?|notifications?|audio|sound|track|tracking|patrol) /.test(text)) return null;
  if (item.entityId.startsWith('light.')) return 'floodlight';
  if (/ privacy /.test(text)) return 'privacy';
  if (/ motion /.test(text)) return 'motion';
  if (/ (person|people|human) /.test(text)) return 'person';
  if (/ (record|recording|recordings) /.test(text)) return 'recording';
  if (/ night vision /.test(text)) return 'nightVision';
  if (/ presets? /.test(text)) return 'preset';
  if (/ (detect|detection|detections) /.test(text)) return 'detection';
  return null;
}

// A camera device carries dozens of configuration switches and pickers; the
// detail keeps what people actually change: privacy, motion and person
// detection, recording, the floodlight, night vision and the preset
// positions, then the other detections. Works on the sheet's toggles and on
// its settings, before the settings are cut to a short list.
export function pickCameraControls<T extends CameraControl>(items: T[]): T[] {
  return items
    .map((item) => ({ item, kind: controlKind(item) }))
    .filter((entry): entry is { item: T; kind: CameraControlKind } => entry.kind !== null)
    .sort((first, second) => KIND_ORDER.indexOf(first.kind) - KIND_ORDER.indexOf(second.kind))
    .map((entry) => entry.item);
}

export type CameraPtzDirection = 'up' | 'down' | 'left' | 'right' | 'up_left' | 'up_right' | 'down_left' | 'down_right';
type StraightDirection = 'up' | 'down' | 'left' | 'right';
export type CameraPtzButtons = Partial<Record<StraightDirection, string>>;

const PTZ_VERB = / (move|pan|tilt|ptz|turn) /;
const PTZ_DIRECTIONS: StraightDirection[] = ['up', 'down', 'left', 'right'];

// Integrations without a pan and tilt service (Tapo, some Reolink setups)
// give the camera's device one button per direction: "Move up", "Move left".
// Only buttons of the camera's own device count.
export function findCameraPtzButtons({
  entityId,
  entityRegistry,
  states,
}: {
  entityId: string;
  entityRegistry: HaEntityRegistryEntry[];
  states: MockEntityStateMap;
}): CameraPtzButtons {
  const deviceId = entityRegistry.find((entry) => entry.entityId === entityId)?.deviceId;
  if (!deviceId) return {};
  const buttons: CameraPtzButtons = {};
  for (const entry of entityRegistry) {
    if (entry.deviceId !== deviceId || !entry.entityId.startsWith('button.') || entry.disabledBy || entry.hiddenBy) continue;
    const friendly = states[entry.entityId]?.rawAttributes?.friendly_name;
    const text = ` ${fold(`${entry.entityId.split('.')[1] ?? ''} ${entry.name ?? ''} ${entry.originalName ?? ''} ${typeof friendly === 'string' ? friendly : ''}`)} `;
    if (!PTZ_VERB.test(text)) continue;
    const direction = PTZ_DIRECTIONS.find((candidate) => text.includes(` ${candidate} `));
    if (direction && !buttons[direction]) buttons[direction] = entry.entityId;
  }
  return buttons;
}

export function hasPtzButtons(buttons: CameraPtzButtons) {
  return Object.keys(buttons).length >= 2;
}

// The buttons one move presses: a diagonal is both of its sides.
export function ptzButtonPresses(direction: CameraPtzDirection, buttons: CameraPtzButtons): string[] {
  const sides = direction.split('_') as StraightDirection[];
  return sides.map((side) => buttons[side]).filter((entityId): entityId is string => Boolean(entityId));
}
