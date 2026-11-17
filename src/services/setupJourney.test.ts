import { beforeEach, describe, expect, it } from 'vitest';
import {
  readSetupJourney,
  saveSetupJourney,
  SETUP_JOURNEY_STORAGE_KEY,
} from './setupJourney';

describe('setup journey', () => {
  beforeEach(() => window.localStorage.clear());

  it('starts a fresh installation from the welcome experience', () => {
    expect(readSetupJourney(window.localStorage)).toMatchObject({ phase: 'welcome' });
  });

  it('migrates an existing real installation without replaying onboarding', () => {
    window.localStorage.setItem('hass_auth_tokens', '{}');
    expect(readSetupJourney(window.localStorage)).toMatchObject({ phase: 'done' });
    expect(window.localStorage.getItem(SETUP_JOURNEY_STORAGE_KEY)).not.toBeNull();
  });

  it('always starts a first embedded installation from the welcome screen even when HA tokens are visible', () => {
    window.localStorage.setItem('hass_auth_tokens', '{}');

    expect(readSetupJourney(window.localStorage, { embedded: true })).toMatchObject({
      phase: 'welcome',
    });
    expect(window.localStorage.getItem(SETUP_JOURNEY_STORAGE_KEY)).toBeNull();
  });

  // `detected`, written by the first panel beta, is a phase no release knows
  // since 1.11: such a journey is dropped and the first run starts again.
  it("starts again at the welcome screen from the first beta's detected phase", () => {
    window.localStorage.setItem(
      SETUP_JOURNEY_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        phase: 'detected',
        connectionMethod: 'panel',
        updatedAt: Date.now(),
      }),
    );

    expect(readSetupJourney(window.localStorage, { embedded: true })).toMatchObject({
      phase: 'welcome',
    });
  });

  it('does not replay onboarding for an embedded installation with an existing real layout', () => {
    window.localStorage.setItem('ha.dashboard.builder.layout.v1', '{"version":13}');

    expect(readSetupJourney(window.localStorage, { embedded: true })).toMatchObject({
      phase: 'done',
      connectionMethod: 'panel',
    });
  });

  it('adds the panel transport to an existing embedded setup without replaying it', () => {
    window.localStorage.setItem(
      SETUP_JOURNEY_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        phase: 'done',
        updatedAt: Date.now(),
      }),
    );

    expect(readSetupJourney(window.localStorage, { embedded: true })).toMatchObject({
      phase: 'done',
      connectionMethod: 'panel',
    });
  });

  it('restores the selected setup transport across refreshes', () => {
    saveSetupJourney(
      {
        phase: 'scan',
        hassUrl: 'https://ha.example.test',
        connectionMethod: 'panel',
      },
      window.localStorage,
    );

    expect(readSetupJourney(window.localStorage, { embedded: true })).toMatchObject({
      phase: 'scan',
      connectionMethod: 'panel',
      hassUrl: 'https://ha.example.test',
    });
  });

  it('restores the fast path for a house that already has a shared configuration', () => {
    saveSetupJourney(
      {
        phase: 'existing',
        hassUrl: 'https://ha.example.test',
        connectionMethod: 'direct',
        existingConfiguration: {
          revision: 44,
          updatedAt: '2026-08-26T08:30:00.000Z',
          sections: 3,
          widgets: 12,
        },
      },
      window.localStorage,
    );

    expect(readSetupJourney(window.localStorage)).toMatchObject({
      phase: 'existing',
      existingConfiguration: {
        revision: 44,
        sections: 3,
        widgets: 12,
      },
    });
  });

  it('discards a stored journey left behind by the removed Demo mode', () => {
    window.localStorage.setItem(
      SETUP_JOURNEY_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        phase: 'done',
        mode: 'demo',
        updatedAt: Date.now(),
      }),
    );

    expect(readSetupJourney(window.localStorage)).toMatchObject({ phase: 'welcome' });
  });

  it('keeps a stored journey written before Demo mode was removed', () => {
    window.localStorage.setItem(
      SETUP_JOURNEY_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        phase: 'done',
        mode: 'real',
        connectionMethod: 'direct',
        updatedAt: Date.now(),
      }),
    );

    expect(readSetupJourney(window.localStorage)).toMatchObject({
      phase: 'done',
      connectionMethod: 'direct',
    });
  });
});
