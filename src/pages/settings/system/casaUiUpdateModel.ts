// Casa UI's own update, as HACS (Home Assistant's Marketplace from 2026.11)
// offers it: the `update` entity it keeps for the Casa UI repository, and the step the house is at between "a release is
// out" and "this page runs it". No React here.
//
// HACS installs a release by writing the new files; the Python half starts
// only when Home Assistant restarts, and an open page keeps running the
// frontend it loaded until it is reloaded. So after an install there are two
// more steps, told apart by the version the running integration registered
// its panel with (read from `get_panels`):
//
//   HACS installed X, the integration still runs the old one → restart
//   the integration runs X, this page does not               → reload

import type { UpdateEntityMatch } from './updateEntitiesModel';

export type CasaUiUpdatePhase =
  /** HACS offers a release newer than the installed one. */
  | 'available'
  /** HACS is downloading and writing it. */
  | 'installing'
  /** Installed, but Home Assistant has not restarted into it yet. */
  | 'restart'
  /** Home Assistant runs it; this page still runs the earlier frontend. */
  | 'reload'
  | 'none';

export type CasaUiUpdate = {
  phase: CasaUiUpdatePhase;
  entityId: string | null;
  /** The release HACS offers, or the one it installed, without a leading v. */
  version: string | null;
  /** The release's page on GitHub, from HACS. */
  releaseUrl: string | null;
  /** Install progress 0–100, when HACS reports one. */
  percentage: number | null;
};

const REPOSITORY_PATH = 'github.com/sa-popescu/casa-ui/';

/** "v1.12.0" → "1.12.0"; empty for anything that is not a version. */
export function normalizeVersion(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^v(?=\d)/i, '');
}

/**
 * Compares two release versions: negative when a is older, 0 when equal,
 * positive when newer. A pre-release (1.2.0-beta.1) is older than its release.
 */
export function compareVersions(a: string, b: string): number {
  const [coreA = '', preA = ''] = normalizeVersion(a).split('-', 2);
  const [coreB = '', preB = ''] = normalizeVersion(b).split('-', 2);
  const partsA = coreA.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const partsB = coreB.split('.').map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(partsA.length, partsB.length); index += 1) {
    const difference = (partsA[index] ?? 0) - (partsB[index] ?? 0);
    if (difference !== 0) return difference;
  }
  if (preA === preB) return 0;
  if (!preA) return 1;
  if (!preB) return -1;
  return preA.localeCompare(preB, undefined, { numeric: true });
}

/**
 * The update entity HACS or the Marketplace keeps for Casa UI: its release
 * link points at this repository, or, where it gives none, its title, name or
 * entity id names Casa UI. The Marketplace kept HACS's entity ids.
 */
export function findCasaUiUpdateEntity(updateEntities: UpdateEntityMatch[]): UpdateEntityMatch | null {
  const byRelease = updateEntities.find((entry) => {
    const releaseUrl = entry.entity.rawAttributes?.release_url;
    return typeof releaseUrl === 'string' && releaseUrl.toLowerCase().includes(REPOSITORY_PATH);
  });
  if (byRelease) return byRelease;
  return (
    updateEntities.find((entry) => {
      const title = entry.entity.rawAttributes?.title;
      return (
        (typeof title === 'string' && title.trim().toLowerCase() === 'casa ui') ||
        /^casa ui( update)?$/i.test(entry.title.trim()) ||
        entry.entityId === 'update.casa_ui_update' ||
        entry.entityId === 'update.casa_ui'
      );
    }) ?? null
  );
}

/**
 * Where the house is with Casa UI's update.
 *
 * @param runningVersion the frontend this page runs (__APP_VERSION__).
 * @param serverVersion the version the running integration registered its
 *   panel with, or null while it is not known.
 */
export function resolveCasaUiUpdate(
  entry: UpdateEntityMatch | null,
  runningVersion: string,
  serverVersion: string | null,
): CasaUiUpdate {
  const none: CasaUiUpdate = { phase: 'none', entityId: null, version: null, releaseUrl: null, percentage: null };
  if (!entry) return none;
  const releaseUrlValue = entry.entity.rawAttributes?.release_url;
  const releaseUrl = typeof releaseUrlValue === 'string' && /^https:\/\//.test(releaseUrlValue) ? releaseUrlValue : null;
  const base = { entityId: entry.entityId, releaseUrl, percentage: entry.percentage };

  if (entry.inProgress) {
    return { ...base, phase: 'installing', version: normalizeVersion(entry.latest) || null };
  }
  if (entry.available) {
    return { ...base, phase: 'available', version: normalizeVersion(entry.latest) || null };
  }

  const installed = normalizeVersion(entry.installed);
  const running = normalizeVersion(runningVersion);
  // Only a release newer than this page counts: a build deployed from source
  // can be ahead of what HACS last installed.
  if (!installed || !running || compareVersions(installed, running) <= 0) return none;

  const server = normalizeVersion(serverVersion);
  if (server && compareVersions(server, installed) >= 0) {
    return { ...base, phase: 'reload', version: installed };
  }
  return { ...base, phase: 'restart', version: installed };
}

/** The version the running integration registered the Casa UI panel with. */
export function readPanelVersion(panels: unknown): string | null {
  if (!panels || typeof panels !== 'object') return null;
  const panel = (panels as Record<string, unknown>).casaui;
  if (!panel || typeof panel !== 'object') return null;
  const config = (panel as { config?: unknown }).config;
  if (!config || typeof config !== 'object') return null;
  const version = normalizeVersion((config as { version?: unknown }).version);
  return version || null;
}
