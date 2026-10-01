import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GlassSearchFilterBar from './GlassSearchFilterBar';
import { at } from '../../test/must';

afterEach(cleanup);

const filters = [
  {
    id: 'type',
    label: 'Tipo',
    options: [
      { id: 'all', name: 'Tutti i tipi' },
      { id: 'light', name: 'Luci' },
    ],
    value: 'light',
    defaultValue: 'all',
    onChange: vi.fn(),
  },
];

describe('GlassSearchFilterBar', () => {
  it('supports search, clearing and active filter removal', () => {
    const onQueryChange = vi.fn();
    render(
      <GlassSearchFilterBar
        query="cucina"
        onQueryChange={onQueryChange}
        filters={filters}
        resultCount={3}
        onReset={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onQueryChange).toHaveBeenCalledWith('');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Tipo filter' }));
    expect(at(filters, 0).onChange).toHaveBeenCalledWith('all');
    expect(screen.getByText('3 results')).toBeTruthy();
  });

  it('opens the compact filter sheet and exposes the result action', () => {
    render(
      <GlassSearchFilterBar
        query=""
        onQueryChange={vi.fn()}
        filters={filters}
        resultCount={12}
        onReset={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filters, 1 active' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Filters' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '12 results' })).toBeTruthy();
  });

  it('works as a compact search-only control without exposing empty filters', () => {
    render(
      <GlassSearchFilterBar
        query=""
        onQueryChange={vi.fn()}
        filters={[]}
        resultCount={5}
        onReset={vi.fn()}
        placeholder="Cerca una card"
      />,
    );

    expect(screen.getByRole('searchbox', { name: 'Cerca una card' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open filters' })).toBeNull();
    expect(screen.getByText('5 results')).toBeTruthy();
  });
});
