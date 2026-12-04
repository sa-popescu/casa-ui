import { describe, expect, it } from 'vitest';
import { isServicesPath, resolveServicesLocation, serviceProviderRoute } from './servicesRoutes';
import { resolveSettingsPagePath } from '../settingsRoutes';

describe('Accounts and services addresses', () => {
  it('opens the section and each provider', () => {
    expect(resolveServicesLocation('/settings/services')).toEqual({ kind: 'hub' });
    expect(resolveServicesLocation(serviceProviderRoute('ebloc'))).toEqual({ kind: 'provider', provider: 'ebloc' });
    expect(resolveServicesLocation(serviceProviderRoute('hidroelectrica'))).toEqual({ kind: 'provider', provider: 'hidroelectrica' });
    expect(resolveServicesLocation(serviceProviderRoute('digi'))).toEqual({ kind: 'provider', provider: 'digi' });
    expect(resolveServicesLocation('/settings/services/masina')).toEqual({ kind: 'provider', provider: 'masina' });
    expect(resolveServicesLocation('/settings/services/unknown')).toBeNull();
  });

  it('keeps the address e-bloc.ro had under Home Assistant working', () => {
    expect(resolveServicesLocation('/settings/ha/ebloc')).toEqual({ kind: 'provider', provider: 'ebloc' });
    expect(isServicesPath('/settings/ha/ebloc')).toBe(true);
    expect(resolveSettingsPagePath('/settings/ha/ebloc')).toBe('/settings/ha/ebloc');
    expect(resolveSettingsPagePath('/settings/services/ebloc')).toBe('/settings/services/ebloc');
  });
});
