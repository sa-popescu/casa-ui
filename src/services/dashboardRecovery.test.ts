import { beforeEach, describe, expect, it } from 'vitest';
import type { Widget } from '../types/dashboardModels';
import {
  createDashboardRecoverySnapshot,
  discardDashboardRecoverySnapshot,
  readPendingDashboardRecoverySnapshot,
  restoreDashboardRecoverySnapshot,
} from './dashboardRecovery';
import { loadDashboardLayout, saveDashboardLayout } from './dashboardStorage';
import { REAL_DASHBOARD_RECOVERY_STORAGE_KEY } from './dashboardRuntime';

function widget(id: string): Widget {
  return {
    id,
    kind: 'sensor',
    title: id,
    entityId: `sensor.${id}`,
    status: 'ok',
    isOn: true,
    layout: { i: id, x: 0, y: 0, w: 1, h: 1 },
  };
}

beforeEach(() => window.localStorage.clear());

describe('dashboard layout recovery snapshots', () => {
  it('restores the stable layout captured before an interrupted edit session', () => {
    saveDashboardLayout([], [widget('stable')]);
    expect(createDashboardRecoverySnapshot(window.localStorage).ok).toBe(true);

    saveDashboardLayout([], [widget('edited')]);
    expect(readPendingDashboardRecoverySnapshot(window.localStorage)).not.toBeNull();

    expect(restoreDashboardRecoverySnapshot(window.localStorage).ok).toBe(true);
    expect(loadDashboardLayout().widgets.map(({ id }) => id)).toEqual(['stable']);
    expect(window.localStorage.getItem(REAL_DASHBOARD_RECOVERY_STORAGE_KEY)).toBeNull();
  });

  it('removes a stale snapshot when no layout changes were made', () => {
    saveDashboardLayout([], [widget('unchanged')]);
    expect(createDashboardRecoverySnapshot(window.localStorage).ok).toBe(true);

    expect(readPendingDashboardRecoverySnapshot(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(REAL_DASHBOARD_RECOVERY_STORAGE_KEY)).toBeNull();
  });

  it('discards a pending recovery copy on request', () => {
    saveDashboardLayout([], [widget('before')]);
    createDashboardRecoverySnapshot(window.localStorage);
    saveDashboardLayout([], [widget('after')]);
    expect(window.localStorage.getItem(REAL_DASHBOARD_RECOVERY_STORAGE_KEY)).not.toBeNull();

    expect(discardDashboardRecoverySnapshot(window.localStorage).ok).toBe(true);
    expect(window.localStorage.getItem(REAL_DASHBOARD_RECOVERY_STORAGE_KEY)).toBeNull();
  });
});
