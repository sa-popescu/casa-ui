// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSetupJourney } from '../../services/setupJourney';
import { ExperienceGate } from './ExperienceGate';
import { I18nProvider } from '../../i18n/I18nProvider';

vi.mock('./OnboardingExperience', () => ({
  OnboardingExperience: ({ onJourneyChange }: { onJourneyChange: (journey: object) => void }) => (
    <button
      type="button"
      onClick={() => onJourneyChange({
        version: 2,
        phase: 'done',
        connectionMethod: 'panel',
        updatedAt: Date.now(),
      })}
    >
      Apri la dashboard
    </button>
  ),
}));

vi.mock('../../pages/Home', () => ({
  default: () => <div>Dashboard Casa UI</div>,
}));

describe('ExperienceGate onboarding completion', () => {
  afterEach(cleanup);

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('opens the dashboard after completing onboarding while the embedded route remains /setup', async () => {
    saveSetupJourney({
      phase: 'complete',
      connectionMethod: 'panel',
    }, window.localStorage);

    render(
      <I18nProvider><MemoryRouter initialEntries={['/setup']}>
        <ExperienceGate />
      </MemoryRouter></I18nProvider>,
    );

    // The wizard is loaded on demand, so it appears after a moment.
    fireEvent.click(await screen.findByRole('button', { name: 'Apri la dashboard' }));

    expect(await screen.findByText('Dashboard Casa UI')).toBeTruthy();
  });

  it('keeps the explicit reconnect route in the quick configuration flow', async () => {
    saveSetupJourney({
      phase: 'done',
      connectionMethod: 'panel',
    }, window.localStorage);

    render(
      <I18nProvider><MemoryRouter initialEntries={['/setup?reconnect=1']}>
        <ExperienceGate />
      </MemoryRouter></I18nProvider>,
    );

    expect(await screen.findByRole('button', { name: 'Apri la dashboard' })).toBeTruthy();
    expect(screen.queryByText('Dashboard Casa UI')).toBeNull();
  });
});
