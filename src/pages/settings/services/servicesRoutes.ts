// Settings › Accounts and services: the outside accounts Casa UI reads for
// the house (the building's maintenance portal today; utilities and the like
// later). One list of providers, each with a page of its own, so a new one is
// a row here and a page next to this file. No React here, so the routing can
// be tested without rendering a page.

import type { TranslationKey } from '../../../i18n/translations';

export const SERVICES_ROUTE = '/settings/services';

export const SERVICE_PROVIDERS = ['ebloc', 'hidroelectrica', 'digi', 'masina'] as const;
export type ServiceProvider = (typeof SERVICE_PROVIDERS)[number];

export type ServiceProviderInfo = {
  id: ServiceProvider;
  /** The provider's own name, the same in every language. */
  name: string;
  /** For a section that is no provider of its own (the car), its name in the reader's language. */
  nameKey?: TranslationKey;
  /** What it brings to the house, in the reader's language. */
  descriptionKey: TranslationKey;
  /** The line under the title of its own page. */
  subtitleKey: TranslationKey;
};

export const SERVICE_PROVIDER_INFO: Record<ServiceProvider, ServiceProviderInfo> = {
  ebloc: { id: 'ebloc', name: 'e-bloc.ro', descriptionKey: 'ebloc.rowSubtitle', subtitleKey: 'ebloc.subtitle' },
  hidroelectrica: {
    id: 'hidroelectrica',
    name: 'Hidroelectrica',
    descriptionKey: 'hidroelectrica.rowSubtitle',
    subtitleKey: 'hidroelectrica.subtitle',
  },
  digi: { id: 'digi', name: 'DIGI', descriptionKey: 'digi.rowSubtitle', subtitleKey: 'digi.subtitle' },
  // The cars' papers (rovinietă, RCA, ITP): dates kept in Casa UI, with reminders.
  masina: {
    id: 'masina',
    name: 'Mașină',
    nameKey: 'vehicles.title',
    descriptionKey: 'vehicles.rowSubtitle',
    subtitleKey: 'vehicles.subtitle',
  },
};

export function serviceProviderRoute(provider: ServiceProvider) {
  return `${SERVICES_ROUTE}/${provider}`;
}

// Where the e-bloc.ro page was before it had this section (1.17.0).
const MOVED_ROUTES: Record<string, string> = {
  '/settings/ha/ebloc': serviceProviderRoute('ebloc'),
};

export type ServicesLocation = { kind: 'hub' } | { kind: 'provider'; provider: ServiceProvider } | null;

/** What a /settings/services address shows, or null for an address that is not one. */
export function resolveServicesLocation(path: string): ServicesLocation {
  const moved = MOVED_ROUTES[path];
  if (moved) return resolveServicesLocation(moved);
  if (path === SERVICES_ROUTE) return { kind: 'hub' };
  if (path.startsWith(`${SERVICES_ROUTE}/`)) {
    const provider = path.slice(SERVICES_ROUTE.length + 1);
    return (SERVICE_PROVIDERS as readonly string[]).includes(provider)
      ? { kind: 'provider', provider: provider as ServiceProvider }
      : null;
  }
  return null;
}

export function isServicesPath(path: string) {
  return resolveServicesLocation(path) !== null;
}
