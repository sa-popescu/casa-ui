import type { TranslationKey } from '../../i18n/translations';

export type SettingsManagementSectionId = 'members' | 'ha' | 'panel' | 'config';
export type SettingsManagementSectionIconKey =
  | 'members'
  | 'ha'
  | 'panel'
  | 'config';

export type SettingsManagementSectionDefinition = {
  id: SettingsManagementSectionId;
  /**
   * Catalog keys rather than copy, so the registry cannot drift into one
   * language. A null label is a product name shown as it is everywhere.
   */
  labelKey: TranslationKey | null;
  hintKey: TranslationKey;
  icon: SettingsManagementSectionIconKey;
};

export const SETTINGS_MANAGEMENT_SECTIONS:
  readonly SettingsManagementSectionDefinition[] = [
    {
      id: 'members',
      labelKey: 'settings.management.homeAccess',
      hintKey: 'settings.management.homeAccessHint',
      icon: 'members',
    },
    {
      id: 'ha',
      labelKey: null,
      hintKey: 'settings.management.haHint',
      icon: 'ha',
    },
    {
      id: 'panel',
      labelKey: 'settings.panel.title',
      hintKey: 'settings.panel.subtitle',
      icon: 'panel',
    },
    {
      id: 'config',
      labelKey: 'settings.config.title',
      hintKey: 'settings.management.dataHint',
      icon: 'config',
    },
  ];

/** A section with its copy resolved for the current language. */
export type SettingsManagementSection = SettingsManagementSectionDefinition & {
  label: string;
  hint: string;
};

export function localizeSettingsManagementSections(
  translate: (key: TranslationKey) => string,
): SettingsManagementSection[] {
  return SETTINGS_MANAGEMENT_SECTIONS.map((section) => ({
    ...section,
    // Home Assistant is a product name and reads the same in every language.
    label: section.labelKey ? translate(section.labelKey) : 'Home Assistant',
    hint: translate(section.hintKey),
  }));
}

export function isSettingsManagementSection(
  sectionId: string | undefined,
): sectionId is SettingsManagementSectionId {
  return SETTINGS_MANAGEMENT_SECTIONS.some(
    (section) => section.id === sectionId,
  );
}

export function resolveSettingsManagementSection(
  sectionId: string | undefined,
): SettingsManagementSectionId {
  return isSettingsManagementSection(sectionId) ? sectionId : 'members';
}
