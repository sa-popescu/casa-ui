import { describe, expect, it } from 'vitest';
import type { DashboardSection, Widget } from '../types/dashboardModels';
import { decideEmptySharedHouseLoad } from './dashboardFirstRun';

const section: DashboardSection = {
  id: 'section-living',
  kind: 'stack-grid',
  title: 'Living',
  layout: { i: 'section-living', x: 0, y: 0, w: 12, h: 3 },
};

const widget = (id: string, entityId: string): Widget => ({
  id,
  kind: 'light',
  title: id,
  entityId,
  status: '',
  isOn: false,
  layout: { i: id, x: 0, y: 0, w: 2, h: 1 },
});

describe('decideEmptySharedHouseLoad', () => {
  it('lets an editor create the first document when this browser holds nothing', () => {
    expect(decideEmptySharedHouseLoad({ canManage: true, localDashboard: { sections: [], widgets: [] } })).toBe(
      'first_run',
    );
  });

  it('counts unbound catalog cards as nothing, as the Home generator does', () => {
    expect(
      decideEmptySharedHouseLoad({
        canManage: true,
        localDashboard: { sections: [], widgets: [widget('catalog-clock', ''), widget('catalog-note', '  ')] },
      }),
    ).toBe('first_run');
  });

  it('keeps the explicit migration for a local layout with sections', () => {
    expect(decideEmptySharedHouseLoad({ canManage: true, localDashboard: { sections: [section], widgets: [] } })).toBe(
      'migration_required',
    );
  });

  it('keeps the explicit migration for a local layout with a card bound to an entity', () => {
    expect(
      decideEmptySharedHouseLoad({
        canManage: true,
        localDashboard: { sections: [], widgets: [widget('lamp', 'light.living_room')] },
      }),
    ).toBe('migration_required');
  });

  it('never lets a user who cannot edit the layout create or migrate it', () => {
    expect(decideEmptySharedHouseLoad({ canManage: false, localDashboard: { sections: [], widgets: [] } })).toBe(
      'read_only',
    );
    expect(decideEmptySharedHouseLoad({ canManage: false, localDashboard: { sections: [section], widgets: [] } })).toBe(
      'read_only',
    );
  });
});
