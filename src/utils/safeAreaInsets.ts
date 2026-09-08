/**
 * Runtime bridge for the `--app-safe-*` tokens declared in `src/assets/index.css`.
 *
 * Why this exists: the app is served inside a same-origin `<iframe>` by the Home
 * Assistant custom panel (`custom_components/casaui`, registered with
 * `handle_safe_area: True`, meaning HA hands the panel the full-bleed area and
 * expects the panel to deal with the device insets). Per the CSS spec
 * `env(safe-area-inset-*)` resolves to `0px` in a nested browsing context, so
 * the `env()` values in the stylesheet are correct only when the app runs as a
 * top-level document. When embedded we measure the insets in the host document
 * and copy them into the same four tokens, which keeps every consumer in the
 * stylesheet and the components unchanged.
 */

const INSET_TOKENS = {
  top: '--app-safe-top',
  right: '--app-safe-right',
  bottom: '--app-safe-bottom',
  left: '--app-safe-left',
} as const;

type InsetSide = keyof typeof INSET_TOKENS;
export type SafeAreaInsets = Record<InsetSide, number>;

/** Custom properties Home Assistant publishes on its own root element. */
const HOST_CUSTOM_PROPERTIES: Record<InsetSide, string> = {
  top: '--safe-area-inset-top',
  right: '--safe-area-inset-right',
  bottom: '--safe-area-inset-bottom',
  left: '--safe-area-inset-left',
};

let hasWarnedAboutHostAccess = false;

function warnOnce(message: string, error: unknown): void {
  if (hasWarnedAboutHostAccess) {
    return;
  }
  hasWarnedAboutHostAccess = true;
  console.warn(`[safe-area] ${message}`, error);
}

function toPixels(value: string | null | undefined): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Walk up the frame chain and return the outermost document we are still
 * allowed to touch. Returns `null` when the app is not embedded, or when every
 * ancestor is cross-origin.
 */
function resolveHostDocument(): Document | null {
  try {
    let frame: Window = window;
    let host: Document | null = null;

    while (frame.parent && frame.parent !== frame) {
      const parentDocument = frame.parent.document; // throws when cross-origin
      if (!parentDocument?.documentElement) {
        break;
      }
      host = parentDocument;
      frame = frame.parent;
    }

    return host;
  } catch (error) {
    warnOnce('Host document is cross-origin, keeping the env() fallback.', error);
    return null;
  }
}

/**
 * Read the insets the host document actually sees. A hidden probe is used
 * rather than trusting a custom property, because `env()` is the only value
 * guaranteed to be live after a rotation. The custom properties Home Assistant
 * sets are consulted as a second source when the probe reports nothing.
 */
function measureHostInsets(hostDocument: Document): SafeAreaInsets | null {
  const hostWindow = hostDocument.defaultView;
  if (!hostWindow || !hostDocument.body) {
    return null;
  }

  const probe = hostDocument.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    'width:0',
    'height:0',
    'visibility:hidden',
    'pointer-events:none',
    'padding-top:env(safe-area-inset-top,0px)',
    'padding-right:env(safe-area-inset-right,0px)',
    'padding-bottom:env(safe-area-inset-bottom,0px)',
    'padding-left:env(safe-area-inset-left,0px)',
  ].join(';');

  try {
    hostDocument.body.appendChild(probe);
    const probed = hostWindow.getComputedStyle(probe);
    const measured: SafeAreaInsets = {
      top: toPixels(probed.paddingTop),
      right: toPixels(probed.paddingRight),
      bottom: toPixels(probed.paddingBottom),
      left: toPixels(probed.paddingLeft),
    };

    if (measured.top || measured.right || measured.bottom || measured.left) {
      return measured;
    }

    const hostRoot = hostWindow.getComputedStyle(hostDocument.documentElement);
    return {
      top: toPixels(hostRoot.getPropertyValue(HOST_CUSTOM_PROPERTIES.top)),
      right: toPixels(hostRoot.getPropertyValue(HOST_CUSTOM_PROPERTIES.right)),
      bottom: toPixels(hostRoot.getPropertyValue(HOST_CUSTOM_PROPERTIES.bottom)),
      left: toPixels(hostRoot.getPropertyValue(HOST_CUSTOM_PROPERTIES.left)),
    };
  } catch (error) {
    warnOnce('Could not measure the host safe-area insets.', error);
    return null;
  } finally {
    probe.remove();
  }
}

/** Write the measured insets into the tokens, skipping unchanged values. */
export function applySafeAreaInsets(insets: SafeAreaInsets): void {
  const root = document.documentElement;
  (Object.keys(INSET_TOKENS) as InsetSide[]).forEach((side) => {
    const token = INSET_TOKENS[side];
    const next = `${insets[side]}px`;
    if (root.style.getPropertyValue(token) !== next) {
      root.style.setProperty(token, next);
    }
  });
}

/**
 * Read the host insets once and mirror them into the tokens. A no-op when the
 * app is a top-level document (the stylesheet `env()` values are already
 * correct) or when the host is unreachable.
 */
export function syncSafeAreaInsets(): boolean {
  const hostDocument = resolveHostDocument();
  if (!hostDocument) {
    return false;
  }

  const insets = measureHostInsets(hostDocument);
  if (!insets) {
    return false;
  }

  applySafeAreaInsets(insets);
  return true;
}

/**
 * Keep the tokens in sync for the life of the document. Returns a teardown
 * function so tests and hot reloads do not leak listeners.
 */
export function startSafeAreaInsetSync(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const run = () => {
    syncSafeAreaInsets();
  };

  run();

  // The host insets change on rotation and when iOS shows/hides its bars.
  window.addEventListener('resize', run, { passive: true });
  window.addEventListener('orientationchange', run, { passive: true });
  window.visualViewport?.addEventListener('resize', run, { passive: true });

  return () => {
    window.removeEventListener('resize', run);
    window.removeEventListener('orientationchange', run);
    window.visualViewport?.removeEventListener('resize', run);
  };
}
