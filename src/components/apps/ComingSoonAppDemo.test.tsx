import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ComingSoonAppDemo from './ComingSoonAppDemo';

afterEach(() => cleanup());

describe('ComingSoonAppDemo', () => {
  it.each([
    ['pool', 'Perfect water, always', 'pool-spa-preview'],
    ['technical', 'Energy working for you', 'technical-room-preview'],
  ] as const)('renders the %s preview as an explicit non-interactive demo', (variant, headline, assetName) => {
    const { container } = render(<ComingSoonAppDemo variant={variant} />);

    expect(screen.getByRole('heading', { name: headline })).toBeTruthy();
    expect(screen.getAllByText('Demo').length).toBeGreaterThan(0);
    expect(screen.getByText('Coming soon')).toBeTruthy();
    expect(screen.getByText(/Values and controls are not connected to Home Assistant/)).toBeTruthy();
    expect(container.querySelector('img')?.getAttribute('src')).toContain(assetName);
  });
});
