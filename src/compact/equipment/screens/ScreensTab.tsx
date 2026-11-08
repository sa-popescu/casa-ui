import { useId, useState } from 'react';
import { ChevronRight, MessageSquare, RotateCw, Settings2, Sun, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { LastMessageLine } from './LastMessageLine';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import { DeviceBattery } from '../../devices/deviceSettingsUi';
import { formatSpan, isStaleScreen, pageKeyOf, splitScreens } from './screenModel';

export type ScreenFacts = {
  areaName: string | null;
  // Since when Home Assistant has it connected, from its "connected" sensor.
  connectedSince: number | null;
};

type ScreensTabProps = {
  devices: DeviceInfo[] | null;
  failed: boolean;
  outdated: boolean;
  thisDeviceId: string;
  thisDeviceEnabled: boolean;
  isAdmin: boolean;
  now: number;
  factsOf: (device: DeviceInfo) => ScreenFacts;
  onOpen: (deviceId: string) => void;
  onOpenThisDevice: () => void;
  onMessage: (deviceId: string) => void;
  onCommand: (deviceId: string, fields: Record<string, unknown>) => void;
  onForget: (deviceIds: string[]) => void;
};

/**
 * Dispozitive › Ecrane: the tablets, phones and laptops with Casa UI open.
 * The connected ones as cards with what they show and the commands used most
 * (wake, message, reload); the others in a list, since they take no
 * commands until they come back.
 */
export function ScreensTab(props: ScreensTabProps) {
  const { t } = useI18n();
  const { devices, failed, outdated, thisDeviceId, thisDeviceEnabled, isAdmin, now, onForget } = props;
  const onlineTitleId = useId();
  const offlineTitleId = useId();
  const [confirmStale, setConfirmStale] = useState(false);

  if (outdated) return <p className="cx-eq-warning">{t('devices.outdated')}</p>;
  if (devices === null) {
    return (
      <p className="cx-eq-muted" role="status">
        {failed ? t('equipment.screens.unreachable') : t('devices.list.loading')}
      </p>
    );
  }
  const { online, offline } = splitScreens(devices, thisDeviceId);
  const stale = offline.filter((device) => isStaleScreen(device, now));

  return (
    <>
      {failed ? <p className="cx-eq-warning" role="alert">{t('devices.failed')}</p> : null}
      {!thisDeviceEnabled ? (
        <div className="cx-eq-card">
          <span className="cx-eq-card__title">{t('equipment.screens.thisOff')}</span>
          <span className="cx-eq-card__sub">{t('equipment.screens.thisOffHint')}</span>
          <div className="cx-eq-actions">
            <button type="button" className="ui-button" onClick={props.onOpenThisDevice}>
              <Settings2 size={15} aria-hidden="true" />
              {t('equipment.screens.thisOpen')}
            </button>
          </div>
        </div>
      ) : null}

      <section className="cx-eq-section" aria-labelledby={onlineTitleId}>
        <div className="cx-eq-section__head">
          <h2 id={onlineTitleId} className="cx-eq-section__title">
            {t('equipment.screens.online', { count: online.length })}
          </h2>
        </div>
        {online.length === 0 ? (
          <p className="cx-eq-muted">{t('equipment.screens.noneOnline')}</p>
        ) : (
          <div className="cx-eq-grid">
            {online.map((device) => (
              <ScreenCard
                key={device.deviceId}
                device={device}
                isThis={device.deviceId === thisDeviceId}
                facts={props.factsOf(device)}
                now={now}
                onOpen={() => props.onOpen(device.deviceId)}
                onOpenThisDevice={props.onOpenThisDevice}
                onMessage={() => props.onMessage(device.deviceId)}
                onCommand={(fields) => props.onCommand(device.deviceId, fields)}
              />
            ))}
          </div>
        )}
      </section>

      {offline.length > 0 ? (
        <section className="cx-eq-section" aria-labelledby={offlineTitleId}>
          <div className="cx-eq-section__head">
            <h2 id={offlineTitleId} className="cx-eq-section__title">
              {t('equipment.screens.offline', { count: offline.length })}
            </h2>
            <span className="cx-eq-section__hint">{t('equipment.screens.offlineHint')}</span>
          </div>
          <ul className="cx-eq-list">
            {offline.map((device) => (
              <li key={device.deviceId} data-testid="screen-offline-row">
                <span className="cx-eq-dot" aria-hidden="true" />
                <button
                  type="button"
                  className="cx-eq-list__text cx-eq-list__open"
                  onClick={() => props.onOpen(device.deviceId)}
                >
                  <span>{device.name}</span>
                  <span className="cx-eq-muted">
                    {device.seenAt
                      ? t('equipment.screens.seenAgo', { span: formatSpan(now - device.seenAt, t) })
                      : t('equipment.screens.notSinceStart')}
                  </span>
                </button>
                {isAdmin ? (
                  <button
                    type="button"
                    className="ui-button"
                    onClick={() => onForget([device.deviceId])}
                    aria-label={t('devices.forget', { name: device.name })}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    {t('equipment.screens.forget')}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {isAdmin && stale.length > 1 ? (
            confirmStale ? (
              <div className="cx-eq-confirm" role="alert">
                <span>{t('equipment.screens.forgetStaleConfirm', { count: stale.length })}</span>
                <button
                  type="button"
                  className="ui-button ui-button-danger"
                  onClick={() => {
                    setConfirmStale(false);
                    onForget(stale.map((device) => device.deviceId));
                  }}
                >
                  {t('devices.forget.confirm')}
                </button>
                <button type="button" className="ui-button" onClick={() => setConfirmStale(false)}>
                  {t('equipment.cancel')}
                </button>
              </div>
            ) : (
              <button type="button" className="ui-button cx-eq-start" onClick={() => setConfirmStale(true)}>
                <Trash2 size={15} aria-hidden="true" />
                {t('equipment.screens.forgetStale', { count: stale.length })}
              </button>
            )
          ) : null}
        </section>
      ) : null}
    </>
  );
}

function ScreenCard({
  device,
  isThis,
  facts,
  now,
  onOpen,
  onOpenThisDevice,
  onMessage,
  onCommand,
}: {
  device: DeviceInfo;
  isThis: boolean;
  facts: ScreenFacts;
  now: number;
  onOpen: () => void;
  onOpenThisDevice: () => void;
  onMessage: () => void;
  onCommand: (fields: Record<string, unknown>) => void;
}) {
  const { t } = useI18n();
  const pageKey = pageKeyOf(device.page);
  const asleep = device.screen === 'black' || device.screen === 'screensaver';
  const sub = [
    facts.areaName,
    t(device.app === 'installed' ? 'equipment.screens.app' : 'equipment.screens.browser'),
    device.version ? `Casa UI ${device.version}` : null,
  ].filter(Boolean).join(' · ');
  const facts2 = [
    facts.connectedSince ? t('equipment.screens.connectedFor', { span: formatSpan(now - facts.connectedSince, t) }) : null,
    device.screen ? t(`devices.screen.${device.screen}`) : null,
    pageKey ? t('equipment.screens.onPage', { page: t(pageKey) }) : null,
    device.playback === 'playing'
      ? device.title
        ? t('devices.status.playingTitle', { title: device.title })
        : t('devices.status.playing')
      : device.volume !== null
        ? t('equipment.screens.volume', { level: Math.round(device.volume * 100) })
        : null,
    device.locked ? t('devices.locked') : null,
    device.dim > 0 ? t('equipment.screens.dimmed', { level: device.dim }) : null,
  ].filter((fact): fact is string => Boolean(fact));

  return (
    <article className="cx-eq-card" data-has-open="" data-testid="screen-card">
      <div className="cx-eq-card__top">
        <span className="cx-eq-dot" data-tone="online" aria-hidden="true" />
        <span className="cx-eq-card__name">
          <span className="cx-eq-card__title">
            {device.name}
            {isThis ? <span className="cx-eq-badge">{t('devices.list.this')}</span> : null}
          </span>
          {sub ? <span className="cx-eq-card__sub">{sub}</span> : null}
        </span>
        <DeviceBattery device={device} />
      </div>
      <button type="button" className="cx-eq-card__open" onClick={onOpen} aria-label={t('equipment.screens.open', { name: device.name })}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      {facts2.length > 0 ? (
        <ul className="cx-eq-facts">
          {facts2.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      ) : null}
      <LastMessageLine message={device.lastMessage} now={now} />
      <div className="cx-eq-actions">
        {isThis ? (
          <button type="button" className="ui-button" onClick={onOpenThisDevice}>
            <Settings2 size={15} aria-hidden="true" />
            {t('equipment.screens.thisSettings')}
          </button>
        ) : (
          <>
            {asleep ? (
              <button type="button" className="ui-button" onClick={() => onCommand({ command: 'wake' })}>
                <Sun size={15} aria-hidden="true" />
                {t('devices.command.wake')}
              </button>
            ) : null}
            <button type="button" className="ui-button" onClick={onMessage}>
              <MessageSquare size={15} aria-hidden="true" />
              {t('equipment.screens.message')}
            </button>
            <button type="button" className="ui-button" onClick={() => onCommand({ command: 'reload' })}>
              <RotateCw size={15} aria-hidden="true" />
              {t('equipment.screens.reload')}
            </button>
          </>
        )}
      </div>
    </article>
  );
}
