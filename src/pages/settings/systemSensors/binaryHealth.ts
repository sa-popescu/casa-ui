// Whether a binary sensor reports trouble, from its device class or its name.

import { entityDeviceClass } from './sensorEntityRead';
import { buildWords, text } from './sensorText';
import type { SystemSensorMatch } from './systemSensorKinds';

export type BinaryHealth = 'ok' | 'problem' | 'unknown';

const ON_MEANS_OK_CLASSES = new Set(['connectivity', 'running', 'power', 'plug', 'presence']);
const ON_MEANS_PROBLEM_CLASSES = new Set(['problem', 'safety', 'smoke', 'gas', 'heat', 'cold']);

/**
 * Whether a binary sensor reports trouble. The device class decides which
 * state is the bad one ("problem" on = trouble, "connectivity" on = fine);
 * without one, a negative name such as "coordinator down" or "coordonator
 * oprit" means on is the bad state.
 */
export function binaryHealth(match: Pick<SystemSensorMatch, 'entityId' | 'entity'>): BinaryHealth {
  const state = text(match.entity.state).toLowerCase();
  if (state !== 'on' && state !== 'off') {
    return 'unknown';
  }
  const deviceClass = entityDeviceClass(match.entity);
  let onMeansProblem: boolean;
  if (ON_MEANS_PROBLEM_CLASSES.has(deviceClass)) {
    onMeansProblem = true;
  } else if (ON_MEANS_OK_CLASSES.has(deviceClass)) {
    onMeansProblem = false;
  } else {
    const objectId = match.entityId.slice(match.entityId.indexOf('.') + 1);
    const words = buildWords(objectId, text(match.entity.rawAttributes?.friendly_name));
    onMeansProblem = words.has(
      'down', 'offline', 'oprit', 'stale', 'fault', 'error', 'problem', 'problema', 'eroare',
      'under voltage', 'undervoltage', 'disconnected', 'deconectat',
    );
  }
  const isOn = state === 'on';
  return isOn === onMeansProblem ? 'problem' : 'ok';
}
