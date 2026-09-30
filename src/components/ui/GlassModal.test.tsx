import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GlassModal from './GlassModal';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

describe('GlassModal', () => {
  it('provides dialog semantics, locks scrolling and closes with Escape', async () => {
    const onClose = vi.fn();
    const { getByRole } = render(
      <GlassModal isOpen onClose={onClose} title="Conferma" description="Controlla l'operazione">
        <button type="button">Azione</button>
      </GlassModal>,
    );

    expect(getByRole('dialog', { name: 'Conferma' })).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(document.activeElement).toBe(getByRole('button', { name: 'Close window' })));
  });

  it('keeps a non-dismissible modal open and exposes its busy close state', () => {
    const onClose = vi.fn();
    const { getByRole } = render(
      <GlassModal isOpen onClose={onClose} title="Operazione" dismissible={false}>
        <span>Attendi</span>
      </GlassModal>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(getByRole('button', { name: 'Close window' }).hasAttribute('disabled')).toBe(true);
  });

  it('anchors confirmation actions to the bottom of responsive layouts', () => {
    const { getByText } = render(
      <GlassModal
        isOpen
        onClose={() => undefined}
        title="Conferma"
        variant="responsive"
        footer={<button type="button">Continua</button>}
      />,
    );

    expect(getByText('Continua').closest('footer')?.className).toContain('mt-auto');
  });

  it('draws a solid panel on the plain scrim', () => {
    const { getByRole } = render(<GlassModal isOpen onClose={() => undefined} title="Conferma" />);

    const dialog = getByRole('dialog', { name: 'Conferma' });
    expect(dialog.className).toContain('ui-panel');
    expect(dialog.className).not.toMatch(/liquid-glass|backdrop-blur/);
    expect((dialog.previousElementSibling as Element).className).toBe('absolute inset-0 bg-[color:var(--ui-scrim)]');
  });
});
