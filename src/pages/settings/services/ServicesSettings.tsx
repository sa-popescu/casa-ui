// Settings › Accounts and services, for administrators: every outside account
// Casa UI reads for the house, one row per provider with how it is doing, and
// each provider's own page. Loaded only when one of its addresses opens.

import { Building2, Car, Wifi, Zap } from 'lucide-react';
import { useMemo } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { DIGI_LIST_TYPE, parseDigiAccounts } from '../../../services/digiProtocol';
import { EBLOC_LIST_TYPE, parseEblocAccounts } from '../../../services/eblocProtocol';
import { hasHidroelectrica, hidroelectricaTone, readHidroelectricaAccounts } from '../../../services/hidroelectricaAccounts';
import { VEHICLES_LIST_TYPE, VEHICLE_KIND_KEYS, nextVehicleDocument, parseVehicles, vehicleDocumentTone } from '../../../services/vehiclesProtocol';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import { SettingsList } from '../rows/SettingsList';
import { SettingsListRow } from '../rows/SettingsListRow';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import type { StatusTone } from '../statusTone';
import { AccessDeniedNotice } from '../subpages/AccessDeniedNotice';
import { useHaAdminResource } from '../homeAssistant/useHaAdmin';
import { DigiSettingsPage } from './DigiSettingsPage';
import { EblocSettingsPage } from './EblocSettingsPage';
import { HidroelectricaSettingsPage } from './HidroelectricaSettingsPage';
import { VehiclesSettingsPage } from './VehiclesSettingsPage';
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
  hidroelectrica: Zap,
  digi: Wifi,
  masina: Car,
};

const EBLOC_LIST_MESSAGE = { type: EBLOC_LIST_TYPE };
const DIGI_LIST_MESSAGE = { type: DIGI_LIST_TYPE };
const VEHICLES_LIST_MESSAGE = { type: VEHICLES_LIST_TYPE };

type RowProps = { house: SettingsHouse; onNavigate: SettingsNavigate };

function ProviderRow({
  provider,
  value,
  tone,
  onNavigate,
}: {
  provider: ServiceProvider;
  value: string | null;
  tone: StatusTone | undefined;
  onNavigate: SettingsNavigate;
}) {
  const { t } = useI18n();
  const info = SERVICE_PROVIDER_INFO[provider];
  return (
    <SettingsListRow
      icon={PROVIDER_ICONS[provider]}
      title={info.nameKey ? t(info.nameKey) : info.name}
      subtitle={t(info.descriptionKey)}
      value={value}
      tone={tone}
      onClick={() => onNavigate(serviceProviderRoute(provider))}
    />
  );
}

/** e-bloc.ro's row: how many apartments, and whether one needs a new password. */
function EblocRow({ house, onNavigate }: RowProps) {
  const { t } = useI18n();
  const { state } = useHaAdminResource(house, EBLOC_LIST_MESSAGE, parseEblocAccounts);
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
  return <ProviderRow provider="ebloc" value={value} tone={tone} onNavigate={onNavigate} />;
}

/** DIGI's row: what is left to pay, or that a session ended. */
function DigiRow({ house, onNavigate }: RowProps) {
  const { t, formatNumber } = useI18n();
  const { state } = useHaAdminResource(house, DIGI_LIST_MESSAGE, parseDigiAccounts);
  let value: string | null = null;
  let tone: StatusTone | undefined;
  if (state.status === 'ready') {
    const accounts = state.value;
    const failing = accounts.filter((account) => account.status === 'signed_out' || account.status === 'error').length;
    const due = accounts.reduce((sum, account) => sum + (account.amountDue ?? 0), 0);
    value =
      accounts.length === 0
        ? t('services.notConnected')
        : failing > 0
          ? t('services.needsAttention', { count: failing })
          : due > 0
            ? t('digi.amountDue', { amount: `${formatNumber(due, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lei` })
            : t('digi.allPaid');
    tone = accounts.length === 0 ? undefined : failing > 0 ? 'danger' : due > 0 ? 'warn' : 'ok';
  }
  return <ProviderRow provider="digi" value={value} tone={tone} onNavigate={onNavigate} />;
}

/** Hidroelectrica's row: read from its own integration's entities. */
function HidroelectricaRow({ house, onNavigate }: RowProps) {
  const { t } = useI18n();
  const accounts = readHidroelectricaAccounts(house.states);
  let value: string | null;
  let tone: StatusTone | undefined;
  if (!hasHidroelectrica(house.entityRegistry, house.states) || accounts.length === 0) {
    value = t('services.notConnected');
  } else {
    const tones = accounts.map(hidroelectricaTone);
    tone = tones.includes('danger') ? 'danger' : tones.includes('warn') ? 'warn' : 'ok';
    value =
      tone === 'ok'
        ? accounts.some((account) => account.readingOpen)
          ? t('hidroelectrica.readingOpen')
          : t('hidroelectrica.summary', { count: accounts.length })
        : t('services.needsAttention', { count: tones.filter((item) => item !== 'ok').length });
  }
  return <ProviderRow provider="hidroelectrica" value={value} tone={tone} onNavigate={onNavigate} />;
}

/** The car's row: the paper that expires first, and when. */
function VehiclesRow({ house, onNavigate }: RowProps) {
  const { t } = useI18n();
  const { state } = useHaAdminResource(house, VEHICLES_LIST_MESSAGE, parseVehicles);
  let value: string | null = null;
  let tone: StatusTone | undefined;
  if (state.status === 'ready') {
    const next = nextVehicleDocument(state.value);
    if (state.value.length === 0) value = t('vehicles.noneShort');
    else if (!next) value = t('vehicles.summary', { count: state.value.length });
    else {
      const days = next.document.daysLeft;
      const document = t(VEHICLE_KIND_KEYS[next.kind]);
      value =
        days !== null && days < 0
          ? t('vehicles.rowExpired', { document })
          : t('vehicles.rowNext', { document, count: Math.max(days ?? 0, 0) });
      tone = vehicleDocumentTone(days);
    }
  }
  return <ProviderRow provider="masina" value={value} tone={tone} onNavigate={onNavigate} />;
}

const ROWS: Record<ServiceProvider, (props: RowProps) => React.ReactElement> = {
  ebloc: EblocRow,
  hidroelectrica: HidroelectricaRow,
  digi: DigiRow,
  masina: VehiclesRow,
};

function ServicesHub({ house, onNavigate }: RowProps) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <SettingsList title={t('services.providers')}>
        {SERVICE_PROVIDERS.map((provider) => {
          const Row = ROWS[provider];
          return <Row key={provider} house={house} onNavigate={onNavigate} />;
        })}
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
  const providerName = (id: ServiceProvider) => {
    const info = SERVICE_PROVIDER_INFO[id];
    return info.nameKey ? t(info.nameKey) : info.name;
  };

  return (
    <SettingsDetailShell
      title={provider ? providerName(provider) : t('services.title')}
      subtitle={provider ? t(SERVICE_PROVIDER_INFO[provider].subtitleKey) : t('services.subtitle')}
      backLabel={provider ? t('services.title') : undefined}
      onBack={() => onNavigate(provider ? SERVICES_ROUTE : '/settings')}
    >
      {!allowed ? (
        <AccessDeniedNotice message={t('services.adminOnly')} />
      ) : provider === 'ebloc' ? (
        <EblocSettingsPage house={house} />
      ) : provider === 'digi' ? (
        <DigiSettingsPage house={house} />
      ) : provider === 'masina' ? (
        <VehiclesSettingsPage house={house} />
      ) : provider === 'hidroelectrica' ? (
        <HidroelectricaSettingsPage house={house} onNavigate={onNavigate} />
      ) : (
        <ServicesHub house={house} onNavigate={onNavigate} />
      )}
    </SettingsDetailShell>
  );
}
