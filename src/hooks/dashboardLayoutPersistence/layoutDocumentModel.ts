// Pure readings of the shared house document: the fingerprint that says two
// layouts are the same, and the security and rooms settings it carries.
import type {
  DashboardLayoutConfiguration,
  SharedHouseConfiguration,
} from '../../services/dashboardConfigurationRepository';
import {
  createCanonicalJsonFingerprint,
  createDashboardStructuralFingerprint,
} from '../../services/dashboardPersistenceProjection';
import type { SharedPresentationConfiguration } from './layoutPersistenceTypes';

export function dashboardSignature(dashboard: DashboardLayoutConfiguration) {
  return createDashboardStructuralFingerprint(dashboard);
}

export function presentationOf(document: SharedHouseConfiguration | null): SharedPresentationConfiguration | null {
  return document ? { security: document.security, rooms: document.rooms } : null;
}

export function isSamePresentation(
  left: SharedPresentationConfiguration | null,
  right: SharedPresentationConfiguration | null,
) {
  if (left === null || right === null) return left === right;
  return createCanonicalJsonFingerprint(left) === createCanonicalJsonFingerprint(right);
}

/** The security and rooms settings of a house that has never set them. */
export function initialPresentation(): SharedPresentationConfiguration {
  return {
    security: { alarmEntityId: null, visibleSensorEntityIds: null, visibleCameraEntityIds: null },
    rooms: { customRooms: [], hiddenEntitiesByRoom: {} },
  };
}
