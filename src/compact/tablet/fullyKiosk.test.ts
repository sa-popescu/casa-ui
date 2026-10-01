import { describe, expect, it, vi } from 'vitest';
import { createFullyBrightness, findFullyKiosk, FULLY_NIGHT_BRIGHTNESS } from './fullyKiosk';

function fakeFully(brightness: number | string = 180) {
  let current = brightness;
  return {
    getScreenBrightness: vi.fn(() => current),
    setScreenBrightness: vi.fn((value: number) => {
      current = value;
    }),
  };
}

describe('findFullyKiosk', () => {
  it('finds the interface on the page, then on the page around it', () => {
    const fully = fakeFully();
    expect(findFullyKiosk({ fully } as unknown as Window)).toBe(fully);

    const parent = { fully } as unknown as Window;
    const child = { parent } as unknown as Window;
    expect(findFullyKiosk(child)).toBe(fully);
  });

  it('ignores anything that is not the brightness interface, and a parent it cannot read', () => {
    expect(findFullyKiosk({ fully: { showToast: () => undefined } } as unknown as Window)).toBeNull();
    const guarded = {} as Window;
    Object.defineProperty(guarded, 'parent', {
      get() {
        throw new DOMException('Blocked a frame', 'SecurityError');
      },
    });
    expect(findFullyKiosk(guarded)).toBeNull();
    expect(findFullyKiosk(undefined)).toBeNull();
  });
});

describe('createFullyBrightness', () => {
  it('lowers the backlight for the night and puts the day level back', () => {
    const fully = fakeFully(180);
    const brightness = createFullyBrightness(fully);
    expect(brightness.dim()).toBe(true);
    expect(fully.setScreenBrightness).toHaveBeenLastCalledWith(FULLY_NIGHT_BRIGHTNESS);
    // A second dim keeps the day level it read first.
    brightness.dim();
    brightness.restore();
    expect(fully.setScreenBrightness).toHaveBeenLastCalledWith(180);
    // Nothing to put back twice.
    fully.setScreenBrightness.mockClear();
    brightness.restore();
    expect(fully.setScreenBrightness).not.toHaveBeenCalled();
  });

  it('leaves a screen that is already darker alone, and reports an unreadable level', () => {
    const dark = fakeFully(5);
    expect(createFullyBrightness(dark).dim()).toBe(true);
    expect(dark.setScreenBrightness).not.toHaveBeenCalled();

    const unreadable = fakeFully('n/a');
    expect(createFullyBrightness(unreadable).dim()).toBe(false);
    expect(unreadable.setScreenBrightness).not.toHaveBeenCalled();
  });
});
