/**
 * Fully Kiosk Browser, the kiosk browser many wall tablets run, puts a
 * JavaScript object named `fully` on the page. Where it is present, night
 * dimming lowers the real backlight through it instead of laying a dark layer
 * over the picture, which is all a plain web page can do.
 *
 * Feature detection only: nothing here assumes Fully is installed, and a
 * missing method or a call that throws just means "use the overlay".
 */

export type FullyKioskApi = {
  getScreenBrightness?: () => number | string;
  setScreenBrightness?: (value: number) => void;
};

type WindowWithFully = Window & { fully?: unknown };

function asFully(candidate: unknown): FullyKioskApi | null {
  if (!candidate || (typeof candidate !== 'object' && typeof candidate !== 'function')) return null;
  const api = candidate as FullyKioskApi;
  return typeof api.getScreenBrightness === 'function' && typeof api.setScreenBrightness === 'function' ? api : null;
}

/**
 * The interface, looked for on this page and then on the page around it: Casa
 * UI runs in an iframe inside Home Assistant, and Fully injects it into the
 * page it loaded. Reading the parent throws when it is another origin.
 */
export function findFullyKiosk(win: Window | undefined = typeof window === 'undefined' ? undefined : window): FullyKioskApi | null {
  if (!win) return null;
  const own = asFully((win as WindowWithFully).fully);
  if (own) return own;
  try {
    if (win.parent && win.parent !== win) return asFully((win.parent as WindowWithFully).fully);
  } catch {
    // Another origin: not reachable, and not ours to touch.
  }
  return null;
}

/** Fully's brightness runs from 0 to 255. Night brightness: dim, still readable up close. */
export const FULLY_NIGHT_BRIGHTNESS = 12;

function readBrightness(api: FullyKioskApi): number | null {
  try {
    const value = Number(api.getScreenBrightness?.());
    return Number.isFinite(value) && value >= 0 && value <= 255 ? Math.round(value) : null;
  } catch {
    return null;
  }
}

/**
 * Lowers the backlight for the night and puts back what it was. `dim` twice
 * keeps the first reading, so the day brightness is never lost.
 */
export function createFullyBrightness(api: FullyKioskApi) {
  let saved: number | null = null;
  return {
    dim(level = FULLY_NIGHT_BRIGHTNESS): boolean {
      if (saved === null) {
        const current = readBrightness(api);
        if (current === null) return false;
        // Already darker than the night level: leave it be.
        if (current <= level) return true;
        saved = current;
      }
      try {
        api.setScreenBrightness?.(level);
        return true;
      } catch {
        saved = null;
        return false;
      }
    },
    restore() {
      if (saved === null) return;
      const value = saved;
      saved = null;
      try {
        api.setScreenBrightness?.(value);
      } catch {
        // The tablet keeps the night level until someone changes it; nothing to add.
      }
    },
  };
}
