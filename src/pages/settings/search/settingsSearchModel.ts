// The search at the top of Settings: every page of Settings (Casa UI's and
// Home Assistant's) and the things inside them, the integrations, add-ons,
// devices, scenes, scripts, automations and helpers, found by any word of
// their name, the category they are in or what they are for. No React here,
// so the matching can be tested without rendering.

import type { LucideIcon } from 'lucide-react';
import type { HaAddonRow } from '../../../services/haAddonsProtocol';
import { FAILED_ENTRY_STATES, type HaIntegrationEntry } from '../../../services/haAdminProtocol';
import type { HaArea } from '../../../services/haAreas';
import type { HaDeviceRegistryEntry } from '../../../services/haRegistryPresentation';
import type { HaEntityStateMap } from '../../../types/ha';
import type { HaSettingsPage } from '../homeAssistant/haSettingsRoutes';
import { haAddonRoute, haSettingsPageRoute } from '../homeAssistant/haSettingsRoutes';
import type { HubRowTarget } from '../hub/hubRowsModel';
import type { StatusTone } from '../statusTone';

export const SETTINGS_SEARCH_GROUPS = [
  'settings',
  'integrations',
  'addons',
  'devices',
  'automations',
  'helpers',
  'actions',
] as const;
export type SettingsSearchGroup = (typeof SETTINGS_SEARCH_GROUPS)[number];

export type SettingsSearchEntry = {
  id: string;
  group: SettingsSearchGroup;
  title: string;
  /** Where it is, or what kind of thing it is: shown under the title, and searched. */
  context?: string;
  /** Other words it answers to: never shown, only searched. */
  keywords?: string;
  icon?: LucideIcon;
  /** A short state on the right (an integration that does not work), with its tone. */
  value?: string | null;
  tone?: StatusTone;
  target: HubRowTarget;
};

export type SettingsSearchResult = { group: SettingsSearchGroup; entries: SettingsSearchEntry[]; total: number };

export const SEARCH_GROUP_LIMIT = 8;

/** "Rețea" and "retea", "Tapo" and "tapo" are the same search. */
export function foldSearchText(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase().trim();
}

function words(value: string) {
  return foldSearchText(value).split(/[\s,.;:·/()–-]+/).filter(Boolean);
}

/**
 * How well an entry answers the query, lower is better; null when it does not.
 * Every word typed must appear somewhere in the entry; one that starts the
 * title, or a word of it, ranks the entry higher.
 */
export function scoreSearchEntry(entry: SettingsSearchEntry, query: string): number | null {
  const needle = foldSearchText(query);
  const typed = words(query);
  if (typed.length === 0) return null;
  const title = foldSearchText(entry.title);
  const haystack = `${title} ${foldSearchText(entry.context ?? '')} ${foldSearchText(entry.keywords ?? '')}`;
  if (!typed.every((word) => haystack.includes(word))) return null;
  if (title === needle) return 0;
  if (title.startsWith(needle)) return 1;
  const titleWords = words(entry.title);
  if (typed.every((word) => titleWords.some((titleWord) => titleWord.startsWith(word)))) return 2;
  if (typed.every((word) => title.includes(word))) return 3;
  // Then what it is (an integration's name under the title it was given), then the other words it answers to.
  const shown = `${title} ${foldSearchText(entry.context ?? '')}`;
  const shownWords = [...titleWords, ...words(entry.context ?? '')];
  if (typed.every((word) => shownWords.some((candidate) => candidate.startsWith(word)))) return 4;
  if (typed.every((word) => shown.includes(word))) return 5;
  const allWords = [...shownWords, ...words(entry.keywords ?? '')];
  return typed.every((word) => allWords.some((candidate) => candidate.startsWith(word))) ? 6 : 7;
}

/**
 * The entries that answer the query, by group, the best first in each. The
 * group with the best answer comes first ("Tapo" opens the integration before
 * the page that lists integrations); on a tie, the order of SETTINGS_SEARCH_GROUPS.
 */
export function searchSettings(
  entries: readonly SettingsSearchEntry[],
  query: string,
  limit = SEARCH_GROUP_LIMIT,
): SettingsSearchResult[] {
  const scored = entries
    .map((entry) => ({ entry, score: scoreSearchEntry(entry, query) }))
    .filter((candidate): candidate is { entry: SettingsSearchEntry; score: number } => candidate.score !== null);
  const groups = SETTINGS_SEARCH_GROUPS.flatMap((group, order) => {
    const found = scored
      .filter((candidate) => candidate.entry.group === group)
      .sort((left, right) => left.score - right.score || left.entry.title.localeCompare(right.entry.title));
    return found.length
      ? [{ order, best: found[0]!.score, result: { group, entries: found.slice(0, limit).map((candidate) => candidate.entry), total: found.length } }]
      : [];
  });
  return groups.sort((left, right) => left.best - right.best || left.order - right.order).map((group) => group.result);
}

const route = (path: string): HubRowTarget => ({ kind: 'route', path });

/** Opens the integrations with this one unfolded. */
export function integrationRoute(entryId: string) {
  return `${haSettingsPageRoute('integrations')}?entry=${encodeURIComponent(entryId)}`;
}

/** Opens the list of integrations that can be added, already searched for the words typed. */
export function addIntegrationRoute(query: string) {
  return `${haSettingsPageRoute('add-integration')}?q=${encodeURIComponent(query.trim())}`;
}

/** The query an address carries (?<name>=...), or null. */
export function routeQueryParam(route: string | undefined, name: string): string | null {
  const query = route?.split('#', 1)[0]!.split('?')[1];
  if (!query) return null;
  const value = new URLSearchParams(query).get(name);
  return value && value.trim() ? value : null;
}

export function integrationTone(entry: Pick<HaIntegrationEntry, 'disabledBy' | 'state'>): StatusTone {
  if (entry.disabledBy) return 'neutral';
  if (FAILED_ENTRY_STATES.has(entry.state)) return entry.state === 'setup_retry' ? 'warn' : 'danger';
  return entry.state === 'loaded' ? 'ok' : 'neutral';
}

export function integrationSearchEntries(
  integrations: readonly HaIntegrationEntry[],
  label: string,
  icon?: LucideIcon,
  /** The words for an integration that did not start, and for one switched off. */
  states: { failed: string; disabled: string } = { failed: '', disabled: '' },
): SettingsSearchEntry[] {
  return integrations.map((entry) => {
    const title = entry.title || entry.name;
    const tone = integrationTone(entry);
    return {
      value: entry.disabledBy ? states.disabled : tone === 'danger' || tone === 'warn' ? states.failed : null,
      id: `integration:${entry.entryId}`,
      group: 'integrations',
      title,
      context: title === entry.name ? label : `${entry.name} · ${label}`,
      keywords: entry.domain.replace(/_/g, ' '),
      icon,
      tone,
      target: route(integrationRoute(entry.entryId)),
    };
  });
}

export function addonSearchEntries(addons: readonly HaAddonRow[], label: string, icon?: LucideIcon): SettingsSearchEntry[] {
  return addons.map((addon) => ({
    id: `addon:${addon.slug}`,
    group: 'addons',
    title: addon.name,
    context: label,
    keywords: `${addon.slug.replace(/_/g, ' ')} ${addon.description}`,
    icon,
    target: route(haAddonRoute(addon.slug)),
  }));
}

export function deviceSearchEntries(
  devices: readonly HaDeviceRegistryEntry[],
  areas: readonly HaArea[],
  label: string,
  icon?: LucideIcon,
): SettingsSearchEntry[] {
  const areaNames = new Map(areas.map((area) => [area.area_id, area.name]));
  return devices.flatMap((device) => {
    // A registry row for an integration, an add-on or a cloud account, not a device.
    if (device.entryType === 'service') return [];
    const title = (device.nameByUser || device.name || '').trim();
    if (!title) return [];
    const area = device.areaId ? areaNames.get(device.areaId) : undefined;
    return [
      {
        id: `device:${device.id}`,
        group: 'devices' as const,
        title,
        context: [area, device.manufacturer, device.model].filter(Boolean).join(' · ') || label,
        // The maker's own name too, when it was renamed ("Tapo P110" for "Office plug").
        keywords: [device.name, label].filter(Boolean).join(' '),
        icon,
        target: route(`/settings/devices/${encodeURIComponent(device.id)}`),
      },
    ];
  });
}

// The entities that are things Settings manages, and the page each opens.
const ENTITY_PAGES: ReadonlyArray<{ prefix: string; group: SettingsSearchGroup; page: HaSettingsPage | null }> = [
  { prefix: 'scene.', group: 'automations', page: 'scenes' },
  { prefix: 'script.', group: 'automations', page: 'scripts' },
  // Casa UI's own automations page.
  { prefix: 'automation.', group: 'automations', page: null },
  { prefix: 'input_boolean.', group: 'helpers', page: 'helpers' },
  { prefix: 'input_number.', group: 'helpers', page: 'helpers' },
  { prefix: 'input_select.', group: 'helpers', page: 'helpers' },
  { prefix: 'input_text.', group: 'helpers', page: 'helpers' },
  { prefix: 'input_datetime.', group: 'helpers', page: 'helpers' },
  { prefix: 'input_button.', group: 'helpers', page: 'helpers' },
  { prefix: 'counter.', group: 'helpers', page: 'helpers' },
  { prefix: 'timer.', group: 'helpers', page: 'helpers' },
  { prefix: 'schedule.', group: 'helpers', page: 'helpers' },
];

export function entitySearchEntries(
  states: HaEntityStateMap,
  labels: Record<'scenes' | 'scripts' | 'automations' | 'helpers', string>,
  icons: Partial<Record<SettingsSearchGroup, LucideIcon>> = {},
): SettingsSearchEntry[] {
  return Object.entries(states).flatMap(([entityId, state]) => {
    const kind = ENTITY_PAGES.find((candidate) => entityId.startsWith(candidate.prefix));
    if (!kind) return [];
    const friendly = state.rawAttributes?.friendly_name;
    const title = typeof friendly === 'string' && friendly.trim() ? friendly.trim() : entityId.slice(kind.prefix.length).replace(/_/g, ' ');
    const label =
      kind.page === 'scenes' ? labels.scenes : kind.page === 'scripts' ? labels.scripts : kind.page === null ? labels.automations : labels.helpers;
    return [
      {
        id: `entity:${entityId}`,
        group: kind.group,
        title,
        context: label,
        keywords: entityId.replace(/[._]/g, ' '),
        icon: icons[kind.group],
        target: route(kind.page ? haSettingsPageRoute(kind.page) : '/automations'),
      },
    ];
  });
}
