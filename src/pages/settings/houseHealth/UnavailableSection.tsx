import { ChevronRight, Unplug } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { FailingIntegration, UnavailableDevice, UnavailableReport } from './model/unavailableTypes';
import type { HealthSourceStatus } from './houseHealthSources';
import { HEALTH_SECTION_IDS, HealthCard, HealthNote, HealthTag, useHealthTime } from './HouseHealthParts';

const KNOWN_ENTRY_STATES = new Set(['setup_error', 'setup_retry', 'migration_error', 'not_loaded', 'failed_unload']);

function IntegrationItem({ integration }: { integration: FailingIntegration }) {
  const { t } = useI18n();
  const stateLabel = KNOWN_ENTRY_STATES.has(integration.state)
    ? t(`houseHealth.integrations.state.${integration.state}` as TranslationKey)
    : t('houseHealth.integrations.state.other', { state: integration.state });
  // Home Assistant's reason is often an exception; the translation key is
  // the next best thing when it gives no words.
  const reason = integration.reason ?? integration.reasonKey?.replace(/_/g, ' ');
  const affected = integration.unavailableEntityCount > 0
    ? [t('houseHealth.integrations.affected', { count: integration.unavailableEntityCount }), ...integration.deviceNames.slice(0, 4)].join(' · ')
    : null;
  const title = integration.title && integration.title !== integration.domain
    ? `${integration.label} · ${integration.title}`
    : integration.label;
  return (
    <li className="cx-health-row">
      <div className="cx-health-row__body">
        <p className="cx-health-row__title">{title}</p>
        <div className="cx-health-row__tags">
          <HealthTag tone={integration.severity === 'critical' ? 'critical' : 'warning'}>{stateLabel}</HealthTag>
        </div>
        {affected ? <p className="cx-health-row__meta">{affected}</p> : null}
        {reason ? (
          <details className="cx-health-disclosure">
            <summary>{t('houseHealth.integrations.reason')}</summary>
            <p className="cx-health-reason">{reason}</p>
          </details>
        ) : null}
      </div>
    </li>
  );
}

function DeviceItem({
  device,
  now,
  onOpenDevice,
}: {
  device: UnavailableDevice;
  now: number;
  onOpenDevice: (deviceId: string) => void;
}) {
  const { t } = useI18n();
  const time = useHealthTime(now);
  const deviceId = device.deviceId;
  const name = deviceId ? device.name ?? device.key : t('houseHealth.devices.standalone');
  const extent = device.whole
    ? t('houseHealth.devices.whole')
    : t('houseHealth.devices.partial', { unavailable: device.unavailable.length, total: device.total });
  const since = device.sinceStartup
    ? t('houseHealth.devices.sinceStartup')
    : device.sinceMs !== undefined
      ? t('houseHealth.devices.since', { duration: time.duration(device.sinceMs) })
      : null;
  const meta = [device.areaName, since, device.mediaOnly ? t('houseHealth.devices.mediaOff') : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="cx-health-row" data-severity={device.severity}>
      <div className="cx-health-row__body">
        <p className="cx-health-row__title">{name}</p>
        {meta ? <p className="cx-health-row__meta">{meta}</p> : null}
        {/* The verdict and the list of what does not answer on one line;
            the list opens below it. */}
        <div className="cx-health-row__tags cx-health-row__tags--inline">
          <HealthTag tone={device.severity === 'warning' ? 'warning' : undefined}>{extent}</HealthTag>
          <details className="cx-health-disclosure">
            <summary>{t('houseHealth.devices.entities', { count: device.unavailable.length })}</summary>
            <ul>
              {device.unavailable.map((entity) => (
                <li key={entity.entityId}>{entity.name}</li>
              ))}
            </ul>
          </details>
        </div>
      </div>
      {deviceId ? (
        <button
          type="button"
          className="cx-health-icon-button"
          aria-label={t('houseHealth.devices.openNamed', { name })}
          title={t('houseHealth.devices.open')}
          onClick={() => onOpenDevice(deviceId)}
        >
          <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}

export function UnavailableSection({
  report,
  integrationsStatus,
  now,
  onRetryIntegrations,
  onOpenDevice,
}: {
  report: UnavailableReport;
  integrationsStatus: HealthSourceStatus;
  now: number;
  onRetryIntegrations: () => void;
  onOpenDevice: (deviceId: string) => void;
}) {
  const { t } = useI18n();
  const deviceCount = report.groups.reduce((count, group) => count + group.devices.length, 0);
  const integrationNote =
    integrationsStatus === 'loading'
      ? t('houseHealth.integrations.loading')
      : integrationsStatus === 'unsupported'
        ? t('houseHealth.integrations.unsupported')
        : integrationsStatus === 'error'
          ? t('houseHealth.integrations.error')
          : null;

  return (
    <HealthCard id={HEALTH_SECTION_IDS.devices} icon={Unplug} title={t('houseHealth.devices.title')}>
      {report.integrations.length > 0 ? (
        <>
          <h3 className="cx-health-subheading">{t('houseHealth.integrations.title')}</h3>
          <ul className="cx-health-list">
            {report.integrations.map((integration) => (
              <IntegrationItem key={integration.entryId} integration={integration} />
            ))}
          </ul>
        </>
      ) : null}
      {integrationNote ? (
        <HealthNote
          tone={integrationsStatus === 'error' ? 'warning' : undefined}
          action={
            integrationsStatus === 'error' ? (
              <button type="button" className="cx-health-button" onClick={onRetryIntegrations}>
                {t('houseHealth.retry')}
              </button>
            ) : undefined
          }
        >
          {integrationNote}
        </HealthNote>
      ) : null}
      {report.groups.map((group) => (
        <div key={group.domain}>
          <h3 className="cx-health-subheading">{group.label}</h3>
          <ul className="cx-health-list">
            {group.devices.map((device) => (
              <DeviceItem key={device.key} device={device} now={now} onOpenDevice={onOpenDevice} />
            ))}
          </ul>
        </div>
      ))}
      {deviceCount === 0 && report.integrations.length === 0 ? <HealthNote>{t('houseHealth.devices.empty')}</HealthNote> : null}
    </HealthCard>
  );
}
