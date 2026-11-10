// The installed Core and OS versions, read from the Supervisor's update entities.

import type { HaEntityStateMap } from '../../../types/ha';
import { buildWords, text } from './sensorText';

/**
 * Installed Core and OS versions, read from the Supervisor's update entities.
 * They exist on every Home Assistant OS install, so they stand in when the
 * dedicated version sensors are disabled.
 */
export function findHomeAssistantVersions(haStates: HaEntityStateMap): { core: string | null; os: string | null } {
  let core: string | null = null;
  let os: string | null = null;
  Object.entries(haStates).forEach(([entityId, entity]) => {
    if (!entityId.startsWith('update.')) {
      return;
    }
    const installed = text(entity.rawAttributes?.installed_version);
    if (!installed) {
      return;
    }
    const words = buildWords(entityId.slice('update.'.length), text(entity.rawAttributes?.friendly_name));
    if (!core && words.has('home assistant core')) {
      core = installed;
    } else if (!os && words.has('home assistant operating system')) {
      os = installed;
    }
  });
  return { core, os };
}
