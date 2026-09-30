// One polite live region for the compact UI, created on first use. Controls
// that change a value in place (the climate steppers on Home and Rooms) say
// what they did through it, instead of each carrying a live region of its own
// that a screen reader would read on every Home Assistant update.

const CLEAR_DELAY_MS = 50;

let region: HTMLElement | null = null;
let pending: ReturnType<typeof setTimeout> | undefined;

function ensureRegion(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (region?.isConnected) return region;
  region = document.createElement('div');
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-atomic', 'true');
  region.dataset.testid = 'cx-live-region';
  // Visually hidden, still read.
  Object.assign(region.style, {
    position: 'absolute',
    width: '1px',
    height: '1px',
    margin: '-1px',
    padding: '0',
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
    border: '0',
  });
  document.body.appendChild(region);
  return region;
}

export function announcePolite(message: string) {
  const target = ensureRegion();
  if (!target) return;
  // Emptied first, so the same words twice in a row are read twice.
  target.textContent = '';
  if (pending !== undefined) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = undefined;
    target.textContent = message;
  }, CLEAR_DELAY_MS);
}
