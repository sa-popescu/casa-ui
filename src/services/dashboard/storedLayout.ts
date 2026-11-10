// The shape of the dashboard layout this browser stores, its current version,
// and the tables that say which sections, cards and breakpoints are valid.
import type { DashboardSection, SectionKind, Widget, WidgetKind } from '../../types/dashboardModels';
import type {
  DashboardResponsiveLayouts,
  DashboardGridBreakpoint,
  WidgetLayoutOverrides,
  WidgetTypeLayoutOverrides,
} from '../../types/widgetTypeLayout';
import { COMPACT_ONLY_WIDGET_KINDS } from '../../types/dashboardModels';

export const DASHBOARD_LAYOUT_STORAGE_VERSION = 14;

export const VALID_SECTION_KINDS: SectionKind[] = [
  'greeting',
  'weather',
  'scenes',
  'stack-vertical',
  'stack-horizontal',
  'stack-grid',
];

export const VALID_WIDGET_KINDS: WidgetKind[] = [
  'light',
  'switch',
  'climate',
  'camera',
  'sensor',
  'media',
  'alarm',
  'vacuum',
  'lock',
  'cover',
  'fan',
  'members',
  ...COMPACT_ONLY_WIDGET_KINDS,
];
export const VALID_GRID_BREAKPOINTS: DashboardGridBreakpoint[] = ['2xl', 'xl', 'lg', 'md', 'sm', 'xs'];
export const GRID_COLS_BY_BREAKPOINT: Record<DashboardGridBreakpoint, number> = {
  '2xl': 12,
  xl: 12,
  lg: 8,
  md: 6,
  sm: 4,
  xs: 2,
};

export type StoredLayout = {
  version: number;
  sections: DashboardSection[];
  widgets: Widget[];
  widgetTypeLayoutOverrides?: WidgetTypeLayoutOverrides;
  widgetLayoutOverrides?: WidgetLayoutOverrides;
  responsiveLayouts?: DashboardResponsiveLayouts;
};
