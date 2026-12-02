// What each entry of a Settings category says and where it leads, whether it
// is one of Casa UI's rows or one of Home Assistant's pages; and what each
// category says on the hub. No JSX here, so the wording can be tested without
// rendering.

import {
  Activity,
  BellRing,
  ExternalLink,
  House,
  Palette,
  Puzzle,
  SlidersHorizontal,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaAdminSummary } from '../../../services/haAdminProtocol';
import { HA_PAGE_ICONS, HA_PAGE_TITLES, haPageStatus } from '../homeAssistant/haHubRowsModel';
import { HA_EMBEDDED_PAGES, haSettingsPageRoute } from '../homeAssistant/haSettingsRoutes';
import type { SettingsCategory, SettingsCategoryId, SettingsItem } from '../settingsCategories';
import type { Translate } from '../settingsText';
import type { StatusTone } from '../statusTone';
import { describeHubRow, type HubRowContext, type HubRowText, type HubRowView } from './hubRowsModel';

export const CATEGORY_TITLE_KEYS: Record<SettingsCategoryId, TranslationKey> = {
  home: 'settings.category.home',
  devices: 'settings.category.devices',
  automations: 'settings.category.automations',
  alerts: 'settings.category.alerts',
  people: 'settings.category.people',
  personal: 'settings.category.personal',
  system: 'settings.category.system',
  advanced: 'settings.category.advanced',
};

export const CATEGORY_ICONS: Record<SettingsCategoryId, LucideIcon> = {
  home: House,
  devices: Puzzle,
  automations: Workflow,
  alerts: BellRing,
  people: Users,
  personal: Palette,
  system: Activity,
  advanced: SlidersHorizontal,
};

/** A stable name for an entry, for React keys and the search's words. */
export function settingsItemKey(item: SettingsItem): string {
  switch (item.kind) {
    case 'hub':
      return `hub:${item.row}`;
    case 'ha':
      return `ha:${item.page}`;
    case 'haEmbed':
      return `embed:${item.key}`;
    case 'link':
      return `link:${item.key}`;
  }
}

export type SettingsItemText = HubRowText & { formatDay: (value: string) => string };

export function describeSettingsItem(
  item: SettingsItem,
  hub: HubRowContext,
  summary: HaAdminSummary | null,
  text: SettingsItemText,
): HubRowView | null {
  const { t } = text;
  switch (item.kind) {
    case 'hub':
      return describeHubRow(item.row, hub, text);
    case 'ha': {
      const status = haPageStatus(item.page, summary, t, text.formatDay);
      return {
        icon: HA_PAGE_ICONS[item.page],
        // Home Assistant's bell, next to Casa UI's own notifications: named so the two are told apart.
        title: item.page === 'notifications' ? t('settings.category.haNotifications') : t(HA_PAGE_TITLES[item.page].title),
        value: status?.value ?? null,
        tone: status?.tone,
        target: { kind: 'route', path: haSettingsPageRoute(item.page) },
      };
    }
    case 'haEmbed': {
      const page = HA_EMBEDDED_PAGES.find((candidate) => candidate.key === item.key);
      return page
        ? { icon: ExternalLink, title: t(page.titleKey), subtitle: t('settings.category.opensInHa'), target: { kind: 'embed', key: page.key } }
        : null;
    }
    case 'link':
      return { icon: Workflow, title: t('automations.title'), subtitle: t('settings.category.automationsPage'), target: { kind: 'route', path: item.path } };
  }
}

const TONE_WEIGHT: Record<StatusTone, number> = { danger: 3, warn: 2, ok: 0, neutral: 0 };

export type CategoryView = {
  id: SettingsCategoryId;
  icon: LucideIcon;
  title: string;
  /** What it holds, in a few words: the titles of its first entries. */
  subtitle: string;
  /** The entry that most wants attention, its words and tone; none when all is well. */
  value: string | null;
  tone?: StatusTone;
  items: Array<{ item: SettingsItem; view: HubRowView }>;
};

export function describeCategory(
  category: SettingsCategory,
  hub: HubRowContext,
  summary: HaAdminSummary | null,
  text: SettingsItemText,
  t: Translate,
): CategoryView {
  const items = category.items.flatMap((item) => {
    const view = describeSettingsItem(item, hub, summary, text);
    return view ? [{ item, view }] : [];
  });
  const worst = items.reduce<HubRowView | null>((current, { view }) => {
    const weight = view.tone ? TONE_WEIGHT[view.tone] : 0;
    return weight > (current?.tone ? TONE_WEIGHT[current.tone] : 0) ? view : current;
  }, null);
  return {
    id: category.id,
    icon: CATEGORY_ICONS[category.id],
    title: t(CATEGORY_TITLE_KEYS[category.id]),
    subtitle: items
      .slice(0, 4)
      .map(({ view }) => view.title)
      .join(', '),
    // A bare count says nothing on its own; it keeps the entry's name with it.
    value: !worst ? null : !worst.value || /^[\d\s.,]+$/.test(worst.value) ? `${worst.title}${worst.value ? `: ${worst.value}` : ''}` : worst.value,
    tone: worst?.tone,
    items,
  };
}
