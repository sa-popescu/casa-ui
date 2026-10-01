import { describe, expect, it } from 'vitest';
import { at } from '../test/must';
import type { DashboardLayoutConfiguration } from './dashboardConfigurationRepository';
import {
  createDashboardStructuralFingerprint,
  projectDashboardForPersistence,
} from './dashboardPersistenceProjection';

function buildDashboard(): DashboardLayoutConfiguration {
  return {
    storageVersion: 14,
    sections: [],
    widgets: [{
      id: 'light',
      kind: 'light',
      title: 'Luce',
      entityId: 'light.luce',
      status: 'Accesa',
      isOn: true,
      value: 67,
      unit: '%',
      layout: { i: 'light', x: 0, y: 0, w: 2, h: 2 },
    }],
    widgetTypeLayoutOverrides: {},
    widgetLayoutOverrides: {},
    responsiveLayouts: {},
  };
}

describe('dashboard persistence projection', () => {
  it('removes HA runtime values and stores the stable collapsed light height', () => {
    const projected = projectDashboardForPersistence(buildDashboard());
    const widget = projected.widgets[0] as unknown as Record<string, unknown>;

    expect(widget.status).toBeUndefined();
    expect(widget.isOn).toBeUndefined();
    expect(widget.value).toBeUndefined();
    expect(widget.unit).toBeUndefined();
    expect((widget.layout as { h: number }).h).toBe(1);
  });

  it('ignores live state and automatic light expansion in structural comparisons', () => {
    const first = buildDashboard();
    const light = at(first.widgets, 0);
    const second: DashboardLayoutConfiguration = {
      ...first,
      widgets: [{
        ...light,
        status: 'Spenta',
        isOn: false,
        value: 0,
        layout: { ...light.layout, h: 1 },
      }],
    };

    expect(createDashboardStructuralFingerprint(first))
      .toBe(createDashboardStructuralFingerprint(second));
  });

  it('ignores object key order while preserving structural meaning', () => {
    const first = buildDashboard();
    const reordered = {
      responsiveLayouts: first.responsiveLayouts,
      widgetLayoutOverrides: first.widgetLayoutOverrides,
      widgetTypeLayoutOverrides: first.widgetTypeLayoutOverrides,
      widgets: first.widgets.map((widget) => ({
        layout: widget.layout,
        unit: widget.unit,
        value: widget.value,
        isOn: widget.isOn,
        status: widget.status,
        entityId: widget.entityId,
        title: widget.title,
        kind: widget.kind,
        id: widget.id,
      })),
      sections: first.sections,
      storageVersion: first.storageVersion,
    } as DashboardLayoutConfiguration;

    expect(createDashboardStructuralFingerprint(reordered))
      .toBe(createDashboardStructuralFingerprint(first));
  });

});
