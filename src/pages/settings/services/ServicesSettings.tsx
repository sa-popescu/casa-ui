// Settings › Accounts and services, for administrators: every outside account
// Casa UI reads for the house, one row per provider with how it is doing, and
// each provider's own page. Loaded only when one of its addresses opens.

import { Building2 } from 'lucide-react';
import { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { EBLOC_LIST_TYPE, parseEblocAccounts } from '../../../services/eblocProtocol';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import type { StatusTone } from '../statusTone';
import { AccessDeniedNotice } from '../subpages/AccessDeniedNotice';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';
import { EblocSettingsPage } from './EblocSettingsPage';
import {
  SERVICES_ROUTE,
  SERVICE_PROVIDERS,
  SERVICE_PROVIDER_INFO,
  resolveServicesLocation,
  serviceProviderRoute,
  type ServiceProvider,
} from './servicesRoutes';

const PROVIDER_ICONS: Record<ServiceProvider, typeof Building2> = {
  ebloc: Building2,
};

const EBLOC_LIST_MESSAGE = { type: EBLOC_LIST_TYPE };

/** e-bloc.ro's row: how many apartments, and whether one needs a new password. */
function EblocRow({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const { state } = useHaAdminResource(house, EBLOC_LIST_MESSAGE, parseEblocAccounts);
  const info = SERVICE_PROVIDER_INFO.ebloc;
  let value: string | null = null;
  let tone: StatusTone | undefined;
  if (state.status === 'ready') {
    const accounts = state.value;
    const failing = accounts.filter((account) => account.status === 'auth_failed' || account.status === 'error').length;
    value =
      accounts.length === 0
        ? t('services.notConnected')
        : failing > 0
          ? t('services.needsAttention', { count: failing })
          : t('ebloc.summary', { count: accounts.length });
    tone = accounts.length === 0 ? undefined : failing > 0 ? 'danger' : 'ok';
  }
  return (
    <SettingsListRow
      icon={PROVIDER_ICONS.ebloc}
      title={info.name}
      subtitle={t(info.descriptionKey)}
      value={value}
      tone={tone}
      onClick={() => onNavigate(serviceProviderRoute('ebloc'))}
    />
  );
}

function ServicesHub({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <SettingsList title={t('services.providers')}>
        {SERVICE_PROVIDERS.map((provider) =>
          provider === 'ebloc' ? <EblocRow key={provider} house={house} onNavigate={onNavigate} /> : null,
        )}
      </SettingsList>
      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('services.hint')}</p>
    </div>
  );
}

export default function ServicesSettings({
  path,
  house,
  onNavigate,
}: {
  path: string;
  house: SettingsHouse;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const security = useDashboardSecurity();
  const location = useMemo(() => resolveServicesLocation(path), [path]);
  const allowed = security.can('manage_system_maintenance');
  const provider = location?.kind === 'provider' ? location.provider : null;

  return (
    <SettingsDetailShell
      title={provider ? SERVICE_PROVIDER_INFO[provider].name : t('services.title')}
      subtitle={provider ? t('ebloc.subtitle') : t('services.subtitle')}
      backLabel={provider ? t('services.title') : undefined}
      onBack={() => onNavigate(provider ? SERVICES_ROUTE : '/settings')}
    >
      {!allowed ? (
        <AccessDeniedNotice message={t('services.adminOnly')} />
      ) : provider === 'ebloc' ? (
        <EblocSettingsPage house={house} />
      ) : (
        <ServicesHub house={house} onNavigate={onNavigate} />
      )}
    </SettingsDetailShell>
  );
}
