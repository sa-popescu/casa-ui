// The Irrigation workspace's sections: its menu entries, the address of each
// section, and the section an address stands for.

import { CalendarDays, Gauge, LayoutDashboard, Settings2, Sprout } from 'lucide-react';
import type { AppWorkspaceNavigationItem } from '../AppWorkspaceShell';

// Every entry gets its label from the `irrigation.nav.*` translation keys when
// the workspace is rendered, so none is stored here.
export const IRRIGATION_WORKSPACE_NAVIGATION: Omit<AppWorkspaceNavigationItem, 'label'>[] = [
  { id: 'overview', icon: LayoutDashboard },
  { id: 'zones', icon: Sprout },
  { id: 'calendar', icon: CalendarDays },
  { id: 'usage', icon: Gauge },
  { id: 'configuration', icon: Settings2, placement: 'footer', mobileHidden: true },
];

export const IRRIGATION_SECTION_ROUTES = {
  overview: '/appgallery/irrigation',
  zones: '/appgallery/irrigation/zones',
  zonesManagement: '/appgallery/irrigation/zones/manage',
  calendar: '/appgallery/irrigation/calendar',
  usage: '/appgallery/irrigation/consumption',
  configuration: '/appgallery/irrigation/settings',
};

export type IrrigationSection = keyof typeof IRRIGATION_SECTION_ROUTES;

export function isIrrigationSection(sectionId: string): sectionId is IrrigationSection {
  return Object.prototype.hasOwnProperty.call(IRRIGATION_SECTION_ROUTES, sectionId);
}

export function resolveIrrigationSectionFromTarget(pathLike: string): IrrigationSection {
  const fallback = 'overview';
  try {
    const parsed = new URL(pathLike || '/appgallery/irrigation', 'http://dashboard.local');
    const candidates = [parsed.pathname, parsed.hash.replace(/^#/, '')];
    for (const candidate of candidates) {
      const segments = `${candidate ?? ''}`
        .split('/')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);
      const irrigationIndex = segments.findIndex((entry) => entry === 'irrigation');
      if (irrigationIndex === -1) continue;
      const token = segments[irrigationIndex + 1] ?? '';
      if (!token || token === 'overview') return 'overview';
      if (token === 'zones' || token === 'zone') {
        const nestedToken = segments[irrigationIndex + 2] ?? '';
        return nestedToken === 'manage' || nestedToken === 'edit' ? 'zonesManagement' : 'zones';
      }
      if (token === 'calendar' || token === 'schedule') return 'calendar';
      if (token === 'consumption' || token === 'usage' || token === 'consumi') return 'usage';
      if (token === 'settings' || token === 'configuration' || token === 'config') return 'configuration';
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function resolveIrrigationSectionFromLocation(): IrrigationSection {
  if (typeof window === 'undefined') return 'overview';
  return resolveIrrigationSectionFromTarget(window.location.href);
}
