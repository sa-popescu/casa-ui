/**
 * What an alarm panel says about its code: which format it takes, how a typed
 * code is cleaned before it is sent, and whether a target state needs one.
 */

type AlarmAttributes = Record<string, unknown> | null | undefined;

export type AlarmEntityCodeFormat = 'number' | 'text' | null;

// FeatureDetector (logica capability invariata)
export function resolveAlarmCodeFormat(rawAttributes: AlarmAttributes): AlarmEntityCodeFormat {
  const raw = `${rawAttributes?.code_format ?? ''}`.trim().toLowerCase();
  if (raw === 'number' || raw === 'numeric') return 'number';
  if (raw === 'text' || raw === 'string') return 'text';
  return null;
}

export function sanitizeAlarmCode(value: unknown, codeFormat: AlarmEntityCodeFormat): string {
  const raw = `${value ?? ''}`;
  if (codeFormat === 'number') return raw.replace(/[^\d]/g, '').slice(0, 16);
  return raw.trim().slice(0, 48);
}

export function isAlarmCodeRequiredForState(nextState: string, rawAttributes: AlarmAttributes): boolean {
  const codeFormat = resolveAlarmCodeFormat(rawAttributes);
  const codeArmRequired = rawAttributes?.code_arm_required === true;
  const hasCodeCapability = Boolean(codeFormat) || codeArmRequired;
  if (!hasCodeCapability) return false;
  if (nextState === 'disarmed' || nextState === 'triggered') return true;
  return codeArmRequired;
}
