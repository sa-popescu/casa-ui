import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announcePolite, DetailSheet, Tabs } from './index';

function stubMedia({ phone = true, reducedMotion = false }: { phone?: boolean; reducedMotion?: boolean } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width: 767px') ? phone : query.includes('prefers-reduced-motion') ? reducedMotion : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.style.overflow = '';
});

describe('Tabs', () => {
  function Harness() {
    type Tab = 'attention' | 'history' | 'notes';
    const [tab, setTab] = useState<Tab>('attention');
    return (
      <Tabs<Tab>
        label="Activity"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'attention', label: 'Attention' },
          { value: 'history', label: 'History' },
          { value: 'notes', label: 'Notes' },
        ]}
      >
        <p>{`Panel ${tab}`}</p>
      </Tabs>
    );
  }

  it('is a tab list with one tab stop and a panel named by its tab', () => {
    render(<Harness />);
    expect(screen.getByRole('tablist', { name: 'Activity' })).toBeTruthy();
    const attention = screen.getByRole('tab', { name: 'Attention' });
    const history = screen.getByRole('tab', { name: 'History' });
    expect(attention.getAttribute('aria-selected')).toBe('true');
    expect(attention.tabIndex).toBe(0);
    expect(history.tabIndex).toBe(-1);

    const panel = screen.getByRole('tabpanel', { name: 'Attention' });
    expect(panel.textContent).toBe('Panel attention');
    expect(attention.getAttribute('aria-controls')).toBe(panel.id);
  });

  it('moves and selects with the arrow keys, Home and End', () => {
    render(<Harness />);
    const attention = screen.getByRole('tab', { name: 'Attention' });

    fireEvent.keyDown(attention, { key: 'ArrowRight' });
    const history = screen.getByRole('tab', { name: 'History' });
    expect(history.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(history);
    expect(screen.getByRole('tabpanel', { name: 'History' }).textContent).toBe('Panel history');

    fireEvent.keyDown(history, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Notes' }));
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(attention);
    fireEvent.keyDown(attention, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Notes' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(attention.getAttribute('aria-selected')).toBe('true');
  });
});

describe('announcePolite', () => {
  it('speaks through one polite live region, again for the same words', () => {
    vi.useFakeTimers();
    announcePolite('Air conditioner set to 22°');
    act(() => {
      vi.runAllTimers();
    });
    const regions = document.querySelectorAll('[data-testid="cx-live-region"]');
    expect(regions).toHaveLength(1);
    const region = regions[0] as HTMLElement;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('Air conditioner set to 22°');

    announcePolite('Air conditioner set to 22°');
    expect(region.textContent).toBe('');
    act(() => {
      vi.runAllTimers();
    });
    expect(region.textContent).toBe('Air conditioner set to 22°');
    expect(document.querySelectorAll('[data-testid="cx-live-region"]')).toHaveLength(1);
  });
});

describe('DetailSheet', () => {
  function Harness({ onClose, size }: { onClose?: () => void; size?: 'default' | 'full' }) {
    const [open, setOpen] = useState(true);
    return (
      <DetailSheet
        open={open}
        size={size}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        title="Lamp"
        closeLabel="Close"
      >
        <p>Content</p>
      </DetailSheet>
    );
  }

  const drag = (element: Element, from: number, to: number, { steps = 4, stepMs = 40 } = {}) => {
    fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientY: from, timeStamp: 0 });
    for (let step = 1; step <= steps; step += 1) {
      fireEvent.pointerMove(element, { pointerId: 1, clientY: from + ((to - from) * step) / steps, timeStamp: step * stepMs });
    }
    fireEvent.pointerUp(element, { pointerId: 1, clientY: to, timeStamp: steps * stepMs });
  };

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600);
    // jsdom has no PointerEvent; this one carries the pointer id and lets the
    // test set the time of each move, which the flick speed is measured by.
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit & { timeStamp?: number } = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        if (init.timeStamp !== undefined) Object.defineProperty(this, 'timeStamp', { value: init.timeStamp });
      }
    }
    vi.stubGlobal('PointerEvent', TestPointerEvent);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('closes on phones when the grabber is pulled far enough', () => {
    vi.useFakeTimers();
    stubMedia({ phone: true });
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    drag(screen.getByTestId('detail-sheet-grabber'), 100, 300);
    const sheet = screen.getByRole('dialog');
    expect(sheet.style.transform).toBe('translateY(600px)');
    act(() => {
      vi.runAllTimers();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('springs back after a short, slow pull, and ignores the close button', () => {
    stubMedia({ phone: true });
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const sheet = screen.getByRole('dialog');

    drag(screen.getByTestId('detail-sheet-grabber'), 100, 140, { steps: 4, stepMs: 200 });
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet.style.transform).toBe('');

    drag(screen.getByRole('button', { name: 'Close' }), 100, 400);
    expect(sheet.style.transform).toBe('');
  });

  it('closes at once, without sliding, under reduced motion', () => {
    stubMedia({ phone: true, reducedMotion: true });
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    drag(screen.getByRole('heading', { name: 'Lamp' }), 100, 400);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not drag on wider screens or as a full-height sheet', () => {
    stubMedia({ phone: false });
    const onClose = vi.fn();
    const { unmount } = render(<Harness onClose={onClose} />);
    drag(screen.getByTestId('detail-sheet-grabber'), 100, 400);
    expect(onClose).not.toHaveBeenCalled();
    unmount();

    stubMedia({ phone: true });
    render(<Harness onClose={onClose} size="full" />);
    drag(screen.getByTestId('detail-sheet-grabber'), 100, 400);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives focus to the outer opener when a sheet opened from another outlives it', () => {
    function Nested() {
      const [outer, setOuter] = useState(false);
      const [inner, setInner] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOuter(true)}>Search</button>
          <DetailSheet open={outer} onClose={() => setOuter(false)} title="Search" closeLabel="Close search">
            <button type="button" onClick={() => setInner(true)}>Open lamp</button>
            <button type="button" onClick={() => setOuter(false)}>Close only search</button>
          </DetailSheet>
          <DetailSheet open={inner} onClose={() => setInner(false)} title="Lamp" closeLabel="Close lamp">
            <p>Lamp</p>
          </DetailSheet>
        </>
      );
    }
    render(<Nested />);
    const search = screen.getByRole('button', { name: 'Search' });
    search.focus();
    fireEvent.click(search);
    const openLamp = screen.getByRole('button', { name: 'Open lamp' });
    openLamp.focus();
    fireEvent.click(openLamp);
    // The search sheet closes while the lamp stays open; its button goes with it.
    fireEvent.click(screen.getByRole('button', { name: 'Close only search' }));
    expect(screen.queryByRole('button', { name: 'Open lamp' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Close lamp' }));
    expect(document.activeElement).toBe(search);
  });
});
