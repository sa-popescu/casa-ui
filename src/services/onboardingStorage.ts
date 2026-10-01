import { getSafeStorage, safeGetItem, safeSetItem } from './safeStorage';

const ONBOARDING_COMPLETED_VALUE = 'done';

export function isOnboardingCompleted(storageKey: string) {
  return safeGetItem(getSafeStorage(), storageKey) === ONBOARDING_COMPLETED_VALUE;
}

export function markOnboardingCompleted(storageKey: string) {
  safeSetItem(getSafeStorage(), storageKey, ONBOARDING_COMPLETED_VALUE);
}
