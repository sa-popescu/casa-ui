/**
 * What the Security page's camera previews share: how many fit on the
 * overview, how often a preview is refreshed, and what a camera is called
 * when Home Assistant gives it no friendly name.
 */
import type { HaEntityState } from '../../../types/ha';

export const MAX_CAMERAS_ON_DASHBOARD = 4;
export const SECURITY_CAMERA_PREVIEW_REFRESH_MS = 10_000;

export function resolveCameraFriendlyName(entityId: string, liveEntity: HaEntityState | undefined): string {
  const friendlyName =
    typeof liveEntity?.rawAttributes?.friendly_name === 'string' ? liveEntity.rawAttributes.friendly_name.trim() : '';
  if (friendlyName) return friendlyName;
  return (entityId.split('.').pop() ?? entityId)
    .split('_')
    .map((w) => (w ? `${w.charAt(0).toUpperCase()}${w.slice(1)}` : w))
    .join(' ');
}
