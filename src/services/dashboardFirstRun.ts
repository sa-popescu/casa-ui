/**
 * What Casa UI does when Home Assistant holds no shared house document yet.
 *
 * Three answers, decided once the empty store has been read (and a reset
 * marker, if any, has been handled):
 *
 * - **read_only**: the user cannot change the shared layout. Nothing is
 *   written; Home stays as it is until someone who can creates the document.
 * - **migration_required**: this browser holds a layout of its own, stored
 *   before Home Assistant kept the layout. It is only transferred when the
 *   user enters edit mode and says so (initializeFromCurrentDashboard): Casa UI
 *   never builds over it and never publishes it without being asked.
 * - **first_run**: nothing here is worth keeping, so Casa UI may create the
 *   first shared document itself. Home is then built from Home Assistant's
 *   areas and published, the way an empty Home is built after a reset.
 *
 * "Worth keeping" uses the generator's own rule (isPlaceholderDashboard): no
 * section, and no card bound to an entity. The unbound catalog cards an old
 * install shipped with count as nothing, as they do when Home is rebuilt.
 */

import type { DashboardLayoutConfiguration } from './dashboardConfigurationRepository';
import { isPlaceholderDashboard } from './dashboardGeneration';

export type EmptySharedHouseDecision = 'first_run' | 'migration_required' | 'read_only';

export function decideEmptySharedHouseLoad({
  canManage,
  localDashboard,
}: {
  /** The signed-in user may write the shared layout. */
  canManage: boolean;
  /** The layout this browser holds at load time (its own stored copy, or empty). */
  localDashboard: Pick<DashboardLayoutConfiguration, 'sections' | 'widgets'>;
}): EmptySharedHouseDecision {
  if (!canManage) return 'read_only';
  return isPlaceholderDashboard(localDashboard.sections, localDashboard.widgets)
    ? 'first_run'
    : 'migration_required';
}
