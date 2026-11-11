// Tells whether two reads of the shared house document are the same document.
import type { SharedHouseConfiguration } from '../dashboardConfigurationRepository';
import { createCanonicalJsonFingerprint } from '../dashboardPersistenceProjection';

/**
 * The identity of a shared house document: two reads of the same revision
 * with a different fingerprint are two different documents, which is what
 * two devices publishing the same revision would leave behind.
 */
export function sharedHouseConfigurationFingerprint(document: SharedHouseConfiguration) {
  return createCanonicalJsonFingerprint(document);
}

export function isSameSharedHouseConfiguration(
  left: SharedHouseConfiguration | null,
  right: SharedHouseConfiguration | null,
) {
  if (left === null || right === null) return left === right;
  return left.revision === right.revision &&
    sharedHouseConfigurationFingerprint(left) === sharedHouseConfigurationFingerprint(right);
}
