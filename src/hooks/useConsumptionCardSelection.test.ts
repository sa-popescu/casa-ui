import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useConsumptionCardSelection, type ConsumptionCardSelectionInput } from './useConsumptionCardSelection';

function renderSelection(initial: ConsumptionCardSelectionInput) {
  return renderHook((props: ConsumptionCardSelectionInput) => useConsumptionCardSelection(props), {
    initialProps: initial,
  });
}

describe('useConsumptionCardSelection', () => {
  it('opens the editor sheet on the building account when editing starts on a phone', () => {
    const { result, rerender } = renderSelection({ isConsumptionView: true, isEditMode: false, isCompactViewport: true });
    // Nothing on the page selects a card, so without this the sheet never opened.
    rerender({ isConsumptionView: true, isEditMode: true, isCompactViewport: true });
    expect(result.current[0]).toBe('building');
  });

  it('keeps the sheet closed after it is dismissed, until a card is selected again', () => {
    const { result, rerender } = renderSelection({ isConsumptionView: true, isEditMode: true, isCompactViewport: true });
    expect(result.current[0]).toBe('building');

    act(() => result.current[1](null));
    rerender({ isConsumptionView: true, isEditMode: true, isCompactViewport: true });
    expect(result.current[0]).toBeNull();

    act(() => result.current[1]('appliances'));
    expect(result.current[0]).toBe('appliances');
  });

  it('reopens on the building account the next time editing starts', () => {
    const { result, rerender } = renderSelection({ isConsumptionView: true, isEditMode: true, isCompactViewport: true });
    act(() => result.current[1](null));
    rerender({ isConsumptionView: true, isEditMode: false, isCompactViewport: true });
    rerender({ isConsumptionView: true, isEditMode: true, isCompactViewport: true });
    expect(result.current[0]).toBe('building');
  });

  it('always has a card selected for the wide-screen sidebar', () => {
    const { result, rerender } = renderSelection({ isConsumptionView: true, isEditMode: true, isCompactViewport: false });
    act(() => result.current[1](null));
    rerender({ isConsumptionView: true, isEditMode: true, isCompactViewport: false });
    expect(result.current[0]).toBe('building');
  });

  it('clears the selection away from the consumption page', () => {
    const { result, rerender } = renderSelection({ isConsumptionView: true, isEditMode: false, isCompactViewport: false });
    rerender({ isConsumptionView: false, isEditMode: false, isCompactViewport: false });
    expect(result.current[0]).toBeNull();
  });
});
