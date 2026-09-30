import { describe, expect, it } from 'vitest';
import type { DashboardSection, Widget } from '../../../types/dashboardModels';
import { syncWidgetsWithStates } from './useWidgetLiveSync';
import { createWidgetGridLayout } from './widgetGridLayout';

const section = {
  id: 'room',
  kind: 'stack-grid',
  title: 'Kitchen',
  layout: { i: 'room', x: 0, y: 0, w: 12, h: 10 },
} as DashboardSection;

function card(id: string, kind: Widget['kind'], y: number): Widget {
  return {
    id,
    kind,
    title: id,
    entityId: id,
    status: '',
    isOn: false,
    parentSectionId: 'room',
    layout: { i: id, x: 0, y, w: 2, h: 1 },
  } as Widget;
}

describe('syncWidgetsWithStates', () => {
  it('leaves the layout alone when a light turns on, so Home keeps its order', () => {
    const gridLayout = createWidgetGridLayout({
      sections: [section],
      widgetTypeLayoutOverrides: {},
      widgetLayoutOverrides: {},
      breakpoint: 'lg',
    });
    const off = syncWidgetsWithStates(
      [card('light.a', 'light', 0), card('switch.b', 'switch', 1)],
      { 'light.a': { state: 'off', toggleOn: false }, 'switch.b': { state: 'off' } },
      gridLayout,
    ).widgets;

    const on = syncWidgetsWithStates(
      off,
      { 'light.a': { state: 'on', toggleOn: true }, 'switch.b': { state: 'off' } },
      gridLayout,
    );

    expect(on.widgets).toBe(off);
    expect(on.sections).toBeNull();
  });
});
