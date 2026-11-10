// Where loading the shared dashboard layout from Home Assistant stands, and
// what that state allows.

export type HaDashboardLayoutLoadStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  /**
   * Home Assistant holds no layout and this browser has none worth keeping:
   * the first publication creates the shared document (see dashboardFirstRun).
   */
  | 'first_run'
  | 'migration_required'
  | 'read_only'
  | 'offline'
  | 'unsupported'
  | 'error';

/**
 * Whether a layout the app composes itself (the Home generator) can be
 * published now: onto the loaded document, or as the first one.
 */
export function canPublishDashboardLayout(loadStatus: HaDashboardLayoutLoadStatus) {
  return loadStatus === 'ready' || loadStatus === 'first_run';
}
