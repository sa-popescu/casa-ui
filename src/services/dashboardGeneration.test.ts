import { describe, expect, it } from 'vitest';
import { must } from '../test/must';
import type { DashboardSection, Widget } from '../types/dashboardModels';
import type { DashboardLayoutConfiguration } from './dashboardConfigurationRepository';
import type { DashboardGeneratorPlan } from './generator/generatorTypes';
import { applyGeneratedPlan, hasGeneratedSections, isPlaceholderDashboard } from './dashboardGeneration';

const section = (id: string, y: number, h = 3): DashboardSection => ({
  id,
  kind: 'stack-grid',
  title: id,
  layout: { i: id, x: 0, y, w: 12, h },
});

const widget = (id: string, entityId: string, parentSectionId?: string): Widget => ({
  id,
  kind: 'light',
  title: id,
  entityId,
  status: '',
  isOn: false,
  parentSectionId,
  layout: { i: id, x: 0, y: 0, w: 2, h: 1 },
});

const layoutOf = (
  sections: DashboardSection[],
  widgets: Widget[],
  extra: Partial<DashboardLayoutConfiguration> = {},
): DashboardLayoutConfiguration => ({
  storageVersion: 14,
  sections,
  widgets,
  widgetTypeLayoutOverrides: {},
  widgetLayoutOverrides: {},
  responsiveLayouts: {},
  ...extra,
});

const planOf = (sections: DashboardSection[], widgets: Widget[]): DashboardGeneratorPlan => ({
  sections,
  widgets,
  rooms: [],
  emptyAreaNames: [],
  cardCount: widgets.length,
  skippedUnavailableCount: 0,
});

// What a run over the bedroom and the hallway produces.
const freshPlan = () =>
  planOf(
    [section('section-generated-dormitor', 0, 4), section('section-generated-hol', 4, 3)],
    [
      widget('fan.generated_dormitor__fan_ceiling_fan', 'fan.ceiling_fan', 'section-generated-dormitor'),
      widget('camera.generated_hol__camera_tapo_hd', 'camera.tapo_hd', 'section-generated-hol'),
    ],
  );

describe('isPlaceholderDashboard', () => {
  it('counts an empty dashboard and unbound placeholder cards as nothing arranged', () => {
    expect(isPlaceholderDashboard([], [])).toBe(true);
    // The shape the installation actually had: three catalog cards, no entity.
    expect(isPlaceholderDashboard([], [widget('switch.1', ''), widget('light.1', ' '), widget('climate.1', '')])).toBe(
      true,
    );
  });

  it('treats a single bound card or any section as an arrangement', () => {
    expect(isPlaceholderDashboard([], [widget('light.1', 'light.hol')])).toBe(false);
    expect(isPlaceholderDashboard([section('section-stack-grid-1', 0)], [])).toBe(false);
  });
});

describe('hasGeneratedSections', () => {
  it('recognises the sections an earlier run wrote', () => {
    expect(hasGeneratedSections([section('section-stack-grid-1', 0)])).toBe(false);
    expect(hasGeneratedSections([section('section-generated-hol', 0)])).toBe(true);
  });
});

describe('applyGeneratedPlan', () => {
  it('replaces a placeholder dashboard with the plan and drops stale per-card state', () => {
    const current = layoutOf([], [widget('switch.1', '')], {
      responsiveLayouts: { root: { xl: [{ i: 'switch.1', x: 0, y: 0, w: 2, h: 1 }] } },
      widgetLayoutOverrides: { 'switch.1': { xl: { w: 3 } } },
      widgetTypeLayoutOverrides: { light: { xl: { w: 2 } } },
    });
    const plan = freshPlan();
    const next = applyGeneratedPlan(current, plan, 'replace');
    expect(next.sections).toEqual(plan.sections);
    expect(next.widgets).toEqual(plan.widgets);
    expect(next.responsiveLayouts).toEqual({});
    expect(next.widgetLayoutOverrides).toEqual({});
    // Per-kind preferences are the owner's taste, not tied to any card.
    expect(next.widgetTypeLayoutOverrides).toEqual({ light: { xl: { w: 2 } } });
  });

  it('keeps what the owner arranged and puts the plan underneath it', () => {
    const current = layoutOf(
      [section('section-stack-grid-1', 0, 5)],
      [widget('light.manual', 'light.hol', 'section-stack-grid-1'), widget('light.root', 'light.birou')],
    );
    // A root card that reaches lower than the section decides the offset.
    must(current.widgets[1], 'the root card').layout = { i: 'light.root', x: 0, y: 5, w: 2, h: 2 };
    const next = applyGeneratedPlan(current, freshPlan(), 'merge');
    expect(next.sections.map((entry) => [entry.id, entry.layout.y])).toEqual([
      ['section-stack-grid-1', 0],
      ['section-generated-dormitor', 7],
      ['section-generated-hol', 11],
    ]);
    expect(next.widgets.map((entry) => entry.id)).toEqual([
      'light.manual',
      'light.root',
      'fan.generated_dormitor__fan_ceiling_fan',
      'camera.generated_hol__camera_tapo_hd',
    ]);
  });

  it('replaces an earlier run instead of stacking a second copy under it', () => {
    const manual = section('section-stack-grid-1', 0, 4);
    const once = applyGeneratedPlan(layoutOf([manual], []), freshPlan(), 'merge');
    const twice = applyGeneratedPlan(once, freshPlan(), 'merge');
    expect(twice.sections).toEqual(once.sections);
    expect(twice.widgets).toEqual(once.widgets);
  });

  it('prunes layout entries that belonged to the cards it removed', () => {
    const current = layoutOf(
      [section('section-stack-grid-1', 0, 4), section('section-generated-dormitor', 4, 3)],
      [
        widget('light.manual', 'light.hol', 'section-stack-grid-1'),
        widget('light.generated_dormitor__light_old', 'light.old', 'section-generated-dormitor'),
      ],
      {
        responsiveLayouts: {
          root: {
            xl: [
              { i: 'section-stack-grid-1', x: 0, y: 0, w: 12, h: 4 },
              { i: 'section-generated-dormitor', x: 0, y: 4, w: 12, h: 3 },
            ],
          },
          stacks: {
            'section-stack-grid-1': { xl: [{ i: 'light.manual', x: 0, y: 0, w: 2, h: 1 }] },
            'section-generated-dormitor': { xl: [{ i: 'light.generated_dormitor__light_old', x: 0, y: 0, w: 2, h: 1 }] },
          },
        },
        widgetLayoutOverrides: {
          'light.manual': { md: { w: 3 } },
          'light.generated_dormitor__light_old': { md: { w: 4 } },
        },
      },
    );
    const next = applyGeneratedPlan(current, freshPlan(), 'merge');
    expect(next.responsiveLayouts.root?.xl?.map((item) => item.i)).toEqual(['section-stack-grid-1']);
    expect(Object.keys(next.responsiveLayouts.stacks ?? {})).toEqual(['section-stack-grid-1']);
    expect(Object.keys(next.widgetLayoutOverrides)).toEqual(['light.manual']);
    expect(next.widgets.some((entry) => entry.id === 'light.generated_dormitor__light_old')).toBe(false);
  });

  it('leaves a generated card the owner moved into their own section where it is', () => {
    const moved = widget('fan.generated_dormitor__fan_ceiling_fan', 'fan.ceiling_fan', 'section-stack-grid-1');
    const current = layoutOf([section('section-stack-grid-1', 0, 4)], [moved]);
    const next = applyGeneratedPlan(current, freshPlan(), 'merge');
    const copies = next.widgets.filter((entry) => entry.id === moved.id);
    expect(copies).toHaveLength(1);
    expect(must(copies[0], 'the moved card').parentSectionId).toBe('section-stack-grid-1');
  });
});

describe('applyGeneratedPlan keeps the owner\'s choices', () => {
  const at = (entry: Widget, x: number, y: number): Widget => ({ ...entry, layout: { ...entry.layout, x, y } });

  it('carries pins, wide tiles, hidden cards and card settings over to the new cards', () => {
    const previous: Widget = {
      ...widget('fan.old_id', 'fan.ceiling_fan', 'section-generated-dormitor'),
      isFavorite: true,
      compactWide: true,
      compactHidden: true,
      lockRequireAuthToUnlock: true,
    };
    const next = applyGeneratedPlan(
      layoutOf([section('section-generated-dormitor', 0, 4)], [previous]),
      freshPlan(),
      'merge',
    );
    const fan = next.widgets.find((entry) => entry.entityId === 'fan.ceiling_fan');
    expect(fan).toMatchObject({
      id: 'fan.generated_dormitor__fan_ceiling_fan',
      isFavorite: true,
      compactWide: true,
      compactHidden: true,
      lockRequireAuthToUnlock: true,
    });
  });

  it('keeps the order the owner gave the cards of a room', () => {
    const plan = planOf(
      [section('section-generated-hol', 0, 4)],
      [
        at(widget('light.generated_hol__a', 'light.a', 'section-generated-hol'), 0, 0),
        at(widget('light.generated_hol__b', 'light.b', 'section-generated-hol'), 2, 0),
        at(widget('light.generated_hol__new', 'light.new', 'section-generated-hol'), 4, 0),
      ],
    );
    const owner = layoutOf(
      [section('section-generated-hol', 0, 4)],
      [
        at(widget('light.generated_hol__a', 'light.a', 'section-generated-hol'), 2, 0),
        at(widget('light.generated_hol__b', 'light.b', 'section-generated-hol'), 0, 0),
      ],
    );
    const next = applyGeneratedPlan(owner, plan, 'merge');
    const order = [...next.widgets]
      .sort((first, second) => first.layout.y - second.layout.y || first.layout.x - second.layout.x)
      .map((entry) => entry.entityId);
    expect(order).toEqual(['light.b', 'light.a', 'light.new']);
  });
});
