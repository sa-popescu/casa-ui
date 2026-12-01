// Opening a Home Assistant page from Casa UI's Settings: inside Casa UI in a
// frame, or, in the Home Assistant phone app, straight in the app.
//
// In the app a Home Assistant page inside a frame never loads: its frontend
// sees the app's bridge, asks the app for a sign-in, and the app answers only
// the page at the top, so the frame stays on "Loading..." for good.

import type { SettingsNavigate } from "../settingsPageTypes";
import { HA_EMBEDDED_PAGES, haEmbeddedPageRoute } from "./haSettingsRoutes";

type AppBridgeWindow = Window & {
  externalApp?: unknown;
  externalAppV2?: unknown;
  webkit?: { messageHandlers?: { getExternalAuth?: unknown } };
};

/** Whether Casa UI runs inside the Home Assistant app (iOS, macOS or Android). */
export function isInHomeAssistantApp(win: Window = window): boolean {
  const bridge = win as AppBridgeWindow;
  return Boolean(
    bridge.externalApp ||
    bridge.externalAppV2 ||
    bridge.webkit?.messageHandlers?.getExternalAuth,
  );
}

/** Opens a Home Assistant page in place of the whole Home Assistant window. */
export function openInHomeAssistant(path: string, win: Window = window) {
  try {
    (win.top ?? win).location.assign(path);
  } catch {
    // A top window from another origin: open it in Casa UI's own frame.
    win.location.assign(path);
  }
}

/**
 * Opens one of the embedded Home Assistant pages: inside Casa UI with a way
 * back, or directly in Home Assistant in the app, where a frame cannot load.
 */
export function openHaEmbeddedPage(
  key: string,
  onNavigate: SettingsNavigate,
  options: { path?: string; win?: Window } = {},
) {
  const win = options.win ?? window;
  const page = HA_EMBEDDED_PAGES.find((candidate) => candidate.key === key);
  if (page && isInHomeAssistantApp(win)) {
    openInHomeAssistant(options.path ?? page.path, win);
    return;
  }
  onNavigate(haEmbeddedPageRoute(key));
}
