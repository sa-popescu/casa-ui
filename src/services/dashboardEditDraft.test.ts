import { beforeEach, describe, expect, it } from 'vitest';
import type { DashboardLayoutConfiguration } from './dashboardConfigurationRepository';
import {
  DASHBOARD_EDIT_DRAFT_STORAGE_KEY,
  discardDashboardEditDraft,
  readDashboardEditDraft,
  saveDashboardEditDraft,
} from './dashboardEditDraft';

const dashboard: DashboardLayoutConfiguration = {
  storageVersion: 14,
  sections: [],
  widgets: [{
    id: 'lock',
    kind: 'lock',
    title: 'Porta',
    entityId: 'lock.porta',
    status: 'Chiusa',
    isOn: true,
    value: 90,
    layout: { i: 'lock', x: 0, y: 0, w: 1, h: 2 },
    lockCode: '2580',
  } as never],
  widgetTypeLayoutOverrides: {},
  widgetLayoutOverrides: {},
  responsiveLayouts: {},
};

describe('dashboard edit draft', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('round-trips a draft without runtime values or secrets', () => {
    saveDashboardEditDraft(window.sessionStorage, {
      createdAt: 100,
      baseRevision: 7,
      dashboard,
    });

    const raw = JSON.parse(window.sessionStorage.getItem(DASHBOARD_EDIT_DRAFT_STORAGE_KEY) ?? '{}');
    expect(raw.dashboard.widgets[0].lockCode).toBeUndefined();
    expect(raw.dashboard.widgets[0].status).toBeUndefined();
    expect(raw.dashboard.widgets[0].value).toBeUndefined();
    expect(readDashboardEditDraft(window.sessionStorage)).toMatchObject({
      createdAt: 100,
      baseRevision: 7,
      dashboard: { widgets: [{ status: 'unavailable', isOn: false }] },
    });
  });

  it('supports explicit removal of a stored draft', () => {
    saveDashboardEditDraft(window.sessionStorage, {
      createdAt: 200,
      baseRevision: null,
      dashboard,
    });
    expect(readDashboardEditDraft(window.sessionStorage)).not.toBeNull();
    discardDashboardEditDraft(window.sessionStorage);
    expect(readDashboardEditDraft(window.sessionStorage)).toBeNull();
  });

  it('reads a draft under the current schema name only, and removes one under another', () => {
    const stored = {
      schema: 'casaui-dashboard-edit-draft',
      version: 1,
      createdAt: 1,
      updatedAt: 2,
      baseRevision: 3,
      dashboard: { storageVersion: 14, sections: [], widgets: [] },
    };
    window.sessionStorage.setItem(DASHBOARD_EDIT_DRAFT_STORAGE_KEY, JSON.stringify(stored));
    expect(readDashboardEditDraft(window.sessionStorage)).toMatchObject({ baseRevision: 3, createdAt: 1 });

    // The name releases before 1.0 wrote, and one it never wrote.
    for (const schema of ['premium-home-dashboard-edit-draft', 'another-draft']) {
      window.sessionStorage.setItem(DASHBOARD_EDIT_DRAFT_STORAGE_KEY, JSON.stringify({ ...stored, schema }));
      expect(readDashboardEditDraft(window.sessionStorage)).toBeNull();
      expect(window.sessionStorage.getItem(DASHBOARD_EDIT_DRAFT_STORAGE_KEY)).toBeNull();
    }
  });
});
