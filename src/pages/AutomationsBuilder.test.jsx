import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  AUTOMATIONS_WORKSPACE_AVAILABLE,
  AutomationsBuilder,
} from './AutomationsBuilder';

describe('AutomationsBuilder release availability', () => {
  it('keeps the unfinished workspace behind a clear non-interactive preview', () => {
    render(<AutomationsBuilder />);

    expect(AUTOMATIONS_WORKSPACE_AVAILABLE).toBe(false);
    expect(screen.getByRole('heading', { name: 'Automation builder' })).toBeTruthy();
    expect(screen.getByText('Coming soon')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'This page is evolving' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New automation' })).toBeNull();
  });
});
