// The mark that says music played on this device just before the page was
// reloaded, so the screen agent can ask for it again.

// What played when the page was reloaded (an update, a refresh) is picked up
// again if the reload came within this long. Kept per tab.
const RESUME_KEY = 'casaui.device.resume';
const RESUME_WINDOW_MS = 10 * 60_000;

export function markPlaying(playing: boolean) {
  try {
    if (playing) window.sessionStorage.setItem(RESUME_KEY, String(Date.now()));
    else window.sessionStorage.removeItem(RESUME_KEY);
  } catch {
    // Without session storage a reload simply does not resume.
  }
}

// True once per page load, when music played here shortly before it.
export function takeResumeMark(): boolean {
  try {
    const at = Number(window.sessionStorage.getItem(RESUME_KEY));
    window.sessionStorage.removeItem(RESUME_KEY);
    return Number.isFinite(at) && at > 0 && Date.now() - at < RESUME_WINDOW_MS;
  } catch {
    return false;
  }
}
