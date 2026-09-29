import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Fan, Lightbulb, Snowflake, Sun, Wind } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DetailSheet,
  LinkButton,
  SectionHeader,
  SegmentedControl,
  StatusChip,
  Switch,
  Tile,
  TileGrid,
} from './index';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

describe('Tile', () => {
  it('toggles from the icon and opens from the body, as two separate buttons', () => {
    const onToggle = vi.fn();
    const onOpen = vi.fn();
    render(
      <Tile
        name="Kitchen ambient light"
        status="On"
        icon={Lightbulb}
        tone="light"
        isOn
        onToggle={onToggle}
        toggleLabel="Turn off Kitchen ambient light"
        onOpen={onOpen}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Turn off Kitchen ambient light' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Kitchen ambient light On/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('carries its tone and width for the stylesheet', () => {
    const { container } = render(<Tile name="Air conditioner" status="Off" icon={Snowflake} wide />);
    const tile = container.querySelector('.cx-tile') as HTMLElement;
    expect(tile.dataset.tone).toBe('off');
    expect(tile.dataset.wide).toBe('true');
  });

  it('offers no controls while the device is unavailable, but still opens its detail', () => {
    const onToggle = vi.fn();
    const onOpen = vi.fn();
    render(
      <Tile
        name="Bedroom TV"
        status="Unavailable"
        icon={Fan}
        tone="unavailable"
        onToggle={onToggle}
        onOpen={onOpen}
        openLabel="Open Bedroom TV"
        trailing={<span>50%</span>}
      />,
    );
    // The only button opens the detail, where the user can see why.
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open Bedroom TV' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
    expect(screen.getByText('Unavailable')).toBeTruthy();
    expect(screen.queryByText('50%')).toBeNull();
    expect(document.querySelector('.cx-tile')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('blocks a second toggle while a command is in flight', () => {
    render(<Tile name="Fan" status="Off" icon={Fan} onToggle={vi.fn()} toggleLabel="Turn on Fan" busy />);
    const toggle = screen.getByRole('button', { name: 'Turn on Fan' }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(document.querySelector('.cx-tile')?.getAttribute('aria-busy')).toBe('true');
  });

  it('groups tiles under a name when the grid is labelled', () => {
    render(
      <TileGrid label="Living room">
        <Tile name="TV" status="Off" icon={Fan} />
      </TileGrid>,
    );
    expect(screen.getByRole('group', { name: 'Living room' })).toBeTruthy();
  });
});

describe('SectionHeader and StatusChip', () => {
  it('renders a heading with its meta line and action', () => {
    const onOpen = vi.fn();
    render(
      <SectionHeader
        title="Bedroom"
        meta="23,6° · 41%"
        action={<LinkButton onClick={onOpen}>Open</LinkButton>}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Bedroom' })).toBeTruthy();
    expect(screen.getByText('23,6° · 41%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpen).toHaveBeenCalled();
  });

  it('is a button only when it leads somewhere', () => {
    const onClick = vi.fn();
    const { rerender } = render(<StatusChip value="19°" label="outside" icon={Sun} />);
    expect(screen.queryByRole('button')).toBeNull();

    rerender(<StatusChip value="Humidifier: tank empty" tone="warning" onClick={onClick} />);
    const chip = screen.getByRole('button', { name: 'Humidifier: tank empty' });
    expect(chip.dataset.tone).toBe('warning');
    fireEvent.click(chip);
    expect(onClick).toHaveBeenCalled();
  });
});

describe('Switch and SegmentedControl', () => {
  it('reports the next state of a switch', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Display lights" />);
    const toggle = screen.getByRole('switch', { name: 'Display lights' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('is a radio group that the arrow keys move through', () => {
    function Harness() {
      const [mode, setMode] = useState<'cool' | 'fan'>('cool');
      return (
        <SegmentedControl<'cool' | 'fan'>
          label="Mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'cool', label: 'Cool', icon: Snowflake },
            { value: 'fan', label: 'Fan', icon: Wind },
          ]}
        />
      );
    }
    render(<Harness />);
    const cool = screen.getByRole('radio', { name: 'Cool' });
    const fan = screen.getByRole('radio', { name: 'Fan' });
    expect(cool.getAttribute('aria-checked')).toBe('true');
    expect(cool.tabIndex).toBe(0);
    expect(fan.tabIndex).toBe(-1);

    fireEvent.keyDown(cool, { key: 'ArrowRight' });
    expect(fan.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(fan);
  });
});

describe('DetailSheet', () => {
  function Harness({ onClose }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open air conditioner</button>
        <DetailSheet
          open={open}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
          title="Air conditioner"
          subtitle="Living room · Off"
          icon={Snowflake}
          tone="cool"
          closeLabel="Close"
        >
          <button type="button">Turn on</button>
        </DetailSheet>
      </>
    );
  }

  it('renders nothing while closed', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens as a labelled modal dialog and moves focus into it', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open air conditioner' }));
    const dialog = screen.getByRole('dialog', { name: 'Air conditioner' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('closes on Escape and on the scrim, and gives focus back to the opener', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open air conditioner' });

    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe('');

    fireEvent.click(opener);
    fireEvent.click(screen.getByTestId('detail-sheet-scrim'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps Tab inside the sheet', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open air conditioner' }));
    const dialog = screen.getByRole('dialog');
    const close = screen.getByRole('button', { name: 'Close' });
    const turnOn = screen.getByRole('button', { name: 'Turn on' });

    // Focus starts on the dialog itself; Shift+Tab must not leave it.
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(turnOn);

    turnOn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(turnOn);
  });
});
