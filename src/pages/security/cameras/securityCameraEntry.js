/**
 * Builds what the Security page needs for one camera: the model of its
 * preview card and its entry in the viewer.
 *
 * Kept in JavaScript on purpose. The camera card model is typed to take a
 * whole dashboard widget, and the page has only ever handed it a few of a
 * widget's fields, which cover what the model reads. Stating that in TypeScript would mean inventing the rest
 * of a widget here or changing the model's signature, so the call stays as it
 * was and the types callers see come from the JSDoc below.
 */
import { buildCameraCardModel } from '../../../components/widgets/cameraCardModel';
import { resolveCameraFriendlyName } from './securityCameraModel';

/**
 * @param {string} entityId
 * @param {import('../../../types/ha').HaEntityState | undefined} liveEntity
 * @param {string[]} cameraPtzEntityIds
 * @param {import('../securityTypes').Translate} t
 * @returns {import('../securityTypes').SecurityCameraEntry}
 */
export function buildSecurityCameraEntry(entityId, liveEntity, cameraPtzEntityIds, t) {
  const name = resolveCameraFriendlyName(entityId, liveEntity);
  const model = buildCameraCardModel({
    id: `security-camera-${entityId}`,
    kind: 'camera',
    title: name,
    entityId,
    status: liveEntity ? `${liveEntity.state ?? ''}` : 'unavailable',
  }, liveEntity, t);
  return {
    entityId,
    model,
    viewerItem: {
      entityId,
      name: model.title,
      statusLabel: model.statusLabel,
      subtitle: model.subtitle,
      streamUrl: model.streamUrl,
      snapshotUrl: model.imageUrl,
      isOffline: !model.isAvailable,
      supportsPtz: cameraPtzEntityIds.includes(entityId),
    },
  };
}
