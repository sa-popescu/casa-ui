import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DetailScaffold } from './shared';

afterEach(cleanup);

describe('Consumption detail scaffold', () => {
  // Rendered without an I18nProvider, so the scaffold falls back to the
  // default English catalog for its own copy; the title stays a caller prop.
  it('uses the shared nested-page header and returns to the overview', () => {
    const onBack = vi.fn();

    render(
      <DetailScaffold
        title="Dettaglio Energia"
        onBack={onBack}
        left={<div>Flusso energia</div>}
        right={<div>Statistiche</div>}
      />,
    );

    expect(screen.getByTestId('nested-page-header')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Dettaglio Energia' })).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Consumption' }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
