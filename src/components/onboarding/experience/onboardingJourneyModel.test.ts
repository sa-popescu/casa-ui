import { describe, expect, it } from 'vitest';
import type { SetupScanSummary } from '../../../services/setupJourney';
import {
  hasCategorizedSetupSummary,
  isDiscoveryPhase,
  phaseAfterCompose,
  resolveOnboardingPhase,
  resolveOnboardingStep,
} from './onboardingJourneyModel';

const summary = (patch: Partial<SetupScanSummary> = {}): SetupScanSummary => ({
  entities: 3,
  devices: 1,
  areas: 1,
  unavailable: 0,
  domains: {},
  canManageHa: false,
  ...patch,
});

describe('resolveOnboardingPhase', () => {
  const resolve = (patch: Partial<Parameters<typeof resolveOnboardingPhase>[0]>) =>
    resolveOnboardingPhase({ phase: 'scan', forceConfiguration: false, isEmbedded: false, usesPanelConnection: false, ...patch });

  it('keeps the stored phase as it is', () => {
    expect(resolve({ phase: 'compose' })).toBe('compose');
    expect(resolve({ phase: 'done' })).toBe('done');
  });

  it('opens a finished journey again at the address step, or at the discovery with the panel', () => {
    expect(resolve({ phase: 'done', forceConfiguration: true })).toBe('server');
    expect(resolve({ phase: 'done', forceConfiguration: true, usesPanelConnection: true })).toBe('discover');
    expect(resolve({ phase: 'scan', forceConfiguration: true })).toBe('scan');
  });

  it('sends a frame left on the address or sign-in step back to the discovery', () => {
    expect(resolve({ phase: 'server', isEmbedded: true })).toBe('discover');
    expect(resolve({ phase: 'authorize', isEmbedded: true })).toBe('discover');
    expect(resolve({ phase: 'done', forceConfiguration: true, isEmbedded: true })).toBe('discover');
    expect(resolve({ phase: 'server' })).toBe('server');
  });
});

describe('resolveOnboardingStep', () => {
  it('opens one step per phase', () => {
    expect(resolveOnboardingStep('welcome', {})).toBe('welcome');
    expect(resolveOnboardingStep('discover', {})).toBe('discovery');
    expect(resolveOnboardingStep('detected', {})).toBe('discovery');
    expect(resolveOnboardingStep('server', {})).toBe('connection');
    expect(resolveOnboardingStep('authorize', {})).toBe('connection');
    expect(resolveOnboardingStep('scan', {})).toBe('scan');
    expect(resolveOnboardingStep('compose', {})).toBe('compose');
    expect(resolveOnboardingStep('organize', {})).toBe('organize');
    expect(resolveOnboardingStep('complete', {})).toBe('complete');
    expect(resolveOnboardingStep('done', {})).toBe('complete');
  });

  it('shows the existing configuration only when there is one to show', () => {
    const existingConfiguration = { revision: 1, updatedAt: '2026-10-01T10:00:00Z', sections: 1, widgets: 2 };
    expect(resolveOnboardingStep('existing', { existingConfiguration })).toBe('existing');
    expect(resolveOnboardingStep('existing', {})).toBe('complete');
  });
});

describe('the journey around the scan and the layout', () => {
  it('knows the two discovery phases', () => {
    expect(isDiscoveryPhase('discover')).toBe(true);
    expect(isDiscoveryPhase('detected')).toBe(true);
    expect(isDiscoveryPhase('server')).toBe(false);
  });

  it('shows a summary with groups, domains or an empty home, and scans again otherwise', () => {
    expect(hasCategorizedSetupSummary(undefined)).toBe(false);
    expect(hasCategorizedSetupSummary(summary({ entities: 0 }))).toBe(true);
    expect(hasCategorizedSetupSummary(summary({ groups: { lights: 2 } }))).toBe(true);
    expect(hasCategorizedSetupSummary(summary({ domains: { light: 2 } }))).toBe(true);
    expect(hasCategorizedSetupSummary(summary({ groups: { lights: 0 }, domains: {} }))).toBe(false);
  });

  it('offers the organizer after the layout only to someone who may change Home Assistant', () => {
    expect(phaseAfterCompose(summary({ canManageHa: true }))).toBe('organize');
    expect(phaseAfterCompose(summary())).toBe('complete');
    expect(phaseAfterCompose(undefined)).toBe('complete');
  });
});
