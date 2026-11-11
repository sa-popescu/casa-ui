// Plain reads of an appliance entity: whether a change to it is sensitive,
// whether it is off, its attributes as a number, a text or a list, and how
// many decimals a step has.
import type { HaEntityState } from '../../../../types/ha';
import type { ApplianceEntity } from '../applianceModel';

// Changes that are hard to take back or upset the appliance (calibrating,
// emptying, restarting): asked again before they are sent.
const SENSITIVE_BUTTON = /calibrat|reset|empty|format|reboot|restart|factory|terminate/i;
const SENSITIVE_NUMBER = /sensitivity|calibrat|protection|threshold/i;

export function isSensitive(entity: ApplianceEntity) {
  const text = `${entity.originalName} ${entity.entityId}`;
  if (entity.domain === 'button') return entity.deviceClass === 'restart' || entity.deviceClass === 'update' || SENSITIVE_BUTTON.test(text);
  if (entity.domain === 'number') return SENSITIVE_NUMBER.test(text);
  return false;
}

export function isOff(state: string | undefined) {
  return state === undefined || state === 'off' || state === 'unavailable' || state === 'unknown';
}

export function numberAttr(state: HaEntityState | undefined, key: string) {
  const raw = state?.rawAttributes?.[key];
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : undefined;
}

export function stringAttr(state: HaEntityState | undefined, key: string) {
  const raw = state?.rawAttributes?.[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function listAttr(state: HaEntityState | undefined, key: string) {
  const raw = state?.rawAttributes?.[key];
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

export function decimalsOf(step: number) {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : Math.min(3, text.length - dot - 1);
}
