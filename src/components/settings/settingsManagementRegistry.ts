export type SettingsManagementSectionId = 'members' | 'ha' | 'panel' | 'config';
export type SettingsManagementSectionIconKey =
  | 'members'
  | 'ha'
  | 'panel'
  | 'config';

export type SettingsManagementSectionDefinition = {
  id: SettingsManagementSectionId;
  label: string;
  hint: string;
  icon: SettingsManagementSectionIconKey;
};

export const SETTINGS_MANAGEMENT_SECTIONS:
  readonly SettingsManagementSectionDefinition[] = [
    {
      id: 'members',
      label: 'Casa e accessi',
      hint: 'Membri, ruoli e condivisione',
      icon: 'members',
    },
    {
      id: 'ha',
      label: 'Home Assistant',
      hint: 'Connessione live', // i18n-audit-ignore: registry fallback localized by the settings shell.
      icon: 'ha',
    },
    {
      id: 'panel',
      label: 'Pannello e barra laterale',
      hint: 'Come Casa UI si inserisce in Home Assistant', // i18n-audit-ignore: registry fallback localized by the settings shell.
      icon: 'panel',
    },
    {
      id: 'config',
      label: 'Dati e backup',
      hint: 'Backup, ripristino e reset',
      icon: 'config',
    },
  ];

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
