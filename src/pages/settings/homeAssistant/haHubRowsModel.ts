// What the rows of Home Assistant's settings say: each page's title and
// subtitle, its icon, and the counts the summary gives the rows that have one.
// No JSX here, so the Settings hub and its search can name these pages
// without loading Home Assistant's own settings, which come in their own chunk.

import {
  Bell,
  Clapperboard,
  Code2,
  FileCode2,
  HardDrive,
  MapPin,
  Mic,
  Network,
  Package,
  Puzzle,
  ShieldCheck,
  ScrollText,
  SlidersHorizontal,
  Store,
  ToggleLeft,
  UserCog,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaAdminSummary } from '../../../services/haAdminProtocol';
import type { Translate } from '../settingsText';
import type { StatusTone } from '../statusTone';
import type { HaSettingsPage } from './haSettingsRoutes';

export const HA_PAGE_TITLES: Record<HaSettingsPage, { title: TranslationKey; subtitle: TranslationKey }> = {
  integrations: { title: 'haSettings.integrations.title', subtitle: 'haSettings.integrations.subtitle' },
  repairs: { title: 'haSettings.repairs.title', subtitle: 'haSettings.repairs.subtitle' },
  notifications: { title: 'haSettings.bell.title', subtitle: 'haSettings.bell.subtitle' },
  log: { title: 'haSettings.log.title', subtitle: 'haSettings.log.subtitle' },
  backups: { title: 'haSettings.backups.title', subtitle: 'haSettings.backups.subtitle' },
  addons: { title: 'haSettings.addons.title', subtitle: 'haSettings.addons.subtitle' },
  'addon-store': { title: 'haSettings.addonStore.title', subtitle: 'haSettings.addonStore.subtitle' },
  scenes: { title: 'haSettings.scenes.title', subtitle: 'haSettings.scenes.subtitle' },
  scripts: { title: 'haSettings.scripts.title', subtitle: 'haSettings.scripts.subtitle' },
  helpers: { title: 'haSettings.helpers.title', subtitle: 'haSettings.helpers.subtitle' },
  zones: { title: 'haSettings.zones.title', subtitle: 'haSettings.zones.subtitle' },
  people: { title: 'haSettings.people.title', subtitle: 'haSettings.people.subtitle' },
  general: { title: 'haSettings.general.title', subtitle: 'haSettings.general.subtitle' },
  'add-integration': { title: 'haSettings.addIntegration.title', subtitle: 'haSettings.addIntegration.subtitle' },
  users: { title: 'haSettings.users.title', subtitle: 'haSettings.users.subtitle' },
  energy: { title: 'haSettings.energy.title', subtitle: 'haSettings.energy.subtitle' },
  network: { title: 'haSettings.network.title', subtitle: 'haSettings.network.subtitle' },
  voice: { title: 'haSettings.voice.title', subtitle: 'haSettings.voice.subtitle' },
  'developer-tools': { title: 'haSettings.devTools.title', subtitle: 'haSettings.devTools.subtitle' },
  supervisor: { title: 'haSettings.supervisor.title', subtitle: 'haSettings.supervisor.subtitle' },
};

export type HaHubRow = {
  page: HaSettingsPage;
  icon: typeof Puzzle;
  value: string | null;
  tone?: StatusTone;
};

/** What each row says, from the summary; nothing while it is not known. */
export function haHubRows(
  summary: HaAdminSummary | null,
  t: Translate,
  formatDay: (value: string) => string,
): HaHubRow[] {
  return [
    {
      page: 'integrations',
      icon: Puzzle,
      value: !summary
        ? null
        : summary.integrationsFailed > 0
          ? t('haSettings.hub.integrationsFailed', { count: summary.integrationsFailed })
          : t('haSettings.hub.integrationsCount', { count: summary.integrations }),
      tone: summary ? (summary.integrationsFailed > 0 ? 'danger' : 'ok') : undefined,
    },
    {
      page: 'repairs',
      icon: Wrench,
      value: !summary ? null : summary.repairs > 0 ? t('haSettings.hub.repairsCount', { count: summary.repairs }) : t('haSettings.hub.nothing'),
      tone: summary ? (summary.repairs > 0 ? 'warn' : 'ok') : undefined,
    },
    {
      page: 'notifications',
      icon: Bell,
      value: !summary ? null : summary.notifications > 0 ? t('haSettings.hub.notificationsCount', { count: summary.notifications }) : t('haSettings.hub.nothing'),
      tone: summary && summary.notifications > 0 ? 'warn' : undefined,
    },
    {
      page: 'log',
      icon: ScrollText,
      value:
        !summary || summary.logErrors === null
          ? null
          : summary.logErrors > 0
            ? t('haSettings.hub.logErrors', { count: summary.logErrors })
            : t('haSettings.hub.noErrors'),
      tone: summary && summary.logErrors !== null ? (summary.logErrors > 0 ? 'danger' : 'ok') : undefined,
    },
    {
      page: 'backups',
      icon: HardDrive,
      value:
        !summary || summary.backups === null
          ? null
          : summary.newestBackup
            ? t('haSettings.hub.lastBackup', { date: formatDay(summary.newestBackup) })
            : t('haSettings.hub.noBackups'),
      tone: summary && summary.backups === 0 ? 'warn' : undefined,
    },
    // Only where the Supervisor runs (Home Assistant OS or Supervised).
    ...(summary?.addonsAvailable ? [{ page: 'addons' as const, icon: Package, value: null }] : []),
  ];
}

// The house Home Assistant keeps: drawn by Casa UI, nothing to count.
export const HA_HOUSE_ROWS: ReadonlyArray<{ page: HaSettingsPage; icon: typeof Puzzle }> = [
  { page: 'scenes', icon: Clapperboard },
  { page: 'scripts', icon: FileCode2 },
  { page: 'helpers', icon: ToggleLeft },
  { page: 'zones', icon: MapPin },
  { page: 'people', icon: Users },
  { page: 'users', icon: UserCog },
  { page: 'general', icon: SlidersHorizontal },
];

// How Home Assistant itself runs: energy, network, voice and its tools.
export const HA_SYSTEM_ROWS: ReadonlyArray<{ page: HaSettingsPage; icon: typeof Puzzle }> = [
  { page: 'energy', icon: Zap },
  { page: 'network', icon: Network },
  { page: 'voice', icon: Mic },
  { page: 'developer-tools', icon: Code2 },
];

export const HA_PAGE_ICONS: Record<HaSettingsPage, LucideIcon> = {
  integrations: Puzzle,
  repairs: Wrench,
  notifications: Bell,
  log: ScrollText,
  backups: HardDrive,
  addons: Package,
  'addon-store': Store,
  scenes: Clapperboard,
  scripts: FileCode2,
  helpers: ToggleLeft,
  zones: MapPin,
  people: Users,
  general: SlidersHorizontal,
  'add-integration': Puzzle,
  users: UserCog,
  energy: Zap,
  network: Network,
  voice: Mic,
  'developer-tools': Code2,
  supervisor: ShieldCheck,
};

/** The count or state a page's row shows, from the summary; null where it has none. */
export function haPageStatus(
  page: HaSettingsPage,
  summary: HaAdminSummary | null,
  t: Translate,
  formatDay: (value: string) => string,
): { value: string | null; tone?: StatusTone } | null {
  const row = haHubRows(summary, t, formatDay).find((candidate) => candidate.page === page);
  return row ? { value: row.value, tone: row.tone } : null;
}
