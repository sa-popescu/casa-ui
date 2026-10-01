import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

function Boom({ message }: { message: string }): React.ReactElement {
  throw new Error(message);
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    // The boundary logs the caught error; keep the test output readable.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('reads as a fault for an ordinary runtime error, and shows the message', () => {
    render(
      <ErrorBoundary>
        <Boom message="Cannot read properties of undefined" />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText('Cannot read properties of undefined')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try this view again' })).toBeTruthy();
  });

  it('reads as an update, not a fault, when a chunk is missing after a deploy', () => {
    // Pre-set the marker so the component renders instead of reloading; the
    // reload path is what happens on the first occurrence in a fresh tab.
    window.sessionStorage.setItem('casaui.staleBuildReload.v1', '1');

    render(
      <ErrorBoundary>
        <Boom message="Failed to fetch dynamically imported module: /casaui_static/assets/SecurityDashboard-BK5gruLY.js" />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Casa UI was updated')).toBeTruthy();
    // The raw import URL is noise to the person reading it.
    expect(screen.queryByText(/SecurityDashboard-BK5gruLY/)).toBeNull();
    // Retrying the same view cannot help; only a reload can.
    expect(screen.queryByRole('button', { name: 'Try this view again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('reloads once for a stale build, and not again in the same tab', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    });

    const message = 'Failed to fetch dynamically imported module: /x.js';
    const { unmount } = render(
      <ErrorBoundary>
        <Boom message={message} />
      </ErrorBoundary>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();

    render(
      <ErrorBoundary>
        <Boom message={message} />
      </ErrorBoundary>,
    );
    // Still once: a build that is genuinely broken must not loop the tab.
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Casa UI was updated')).toBeTruthy();
  });
});
