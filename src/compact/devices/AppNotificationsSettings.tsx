import { useCallback, useEffect, useId, useState } from 'react';
import { Switch } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import type { DashboardHaApiCaller } from '../../services/haDashboardConfigurationRepository';
import { resolveRuntimeMode } from '../../services/runtimeMode';
import {
  PUSH_KEY_TYPE,
  PUSH_SUBSCRIBE_TYPE,
  PUSH_TEST_TYPE,
  PUSH_UNSUBSCRIBE_TYPE,
} from '../../services/webPushProtocol';
import { HEADING_CLASS, NOTE_CLASS, Row, SURFACE_CLASS } from './deviceSettingsUi';

type Status = 'checking' | 'off' | 'on' | 'denied' | 'failed';

/** Whether this page can take Casa UI's own notifications: the installed app, with a push service. */
export function canReceiveAppNotifications() {
  return (
    typeof window !== 'undefined' &&
    resolveRuntimeMode() === 'standalone' &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

/** How the subscription is named in Home Assistant: Casa UI and the kind of device. */
export function subscriptionLabel(userAgent: string) {
  const device = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Macintosh/.test(userAgent)
          ? 'Mac'
          : /Windows/.test(userAgent)
            ? 'Windows'
            : null;
  return device ? `Casa UI · ${device}` : 'Casa UI';
}

const answerOf = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? navigator.serviceWorker.ready;
}

/**
 * Dispozitive › Acest dispozitiv › Notificări: the house's notifications on
 * this installed app, with Casa UI's name and icon, instead of the Home
 * Assistant app. A tap opens the notification's own page here.
 */
export function AppNotificationsSettings({ connected, callApi }: { connected: boolean; callApi?: DashboardHaApiCaller }) {
  const { t } = useI18n();
  const titleId = useId();
  const supported = canReceiveAppNotifications();
  const [status, setStatus] = useState<Status>('checking');
  const [busy, setBusy] = useState(false);
  const [tested, setTested] = useState(false);

  const check = useCallback(async () => {
    if (!supported || !callApi || !connected) return;
    if (Notification.permission === 'denied') {
      setStatus('denied');
      return;
    }
    try {
      const subscription = await (await registration()).pushManager.getSubscription();
      if (!subscription) {
        setStatus('off');
        return;
      }
      const answer = answerOf(await callApi({ type: PUSH_KEY_TYPE, endpoint: subscription.endpoint }, { reportError: false }));
      setStatus(answer.subscribed === true ? 'on' : 'off');
    } catch {
      setStatus('off');
    }
  }, [supported, callApi, connected]);

  useEffect(() => {
    void check();
  }, [check]);

  if (!callApi) return null;

  if (!supported) {
    return (
      <section className="mb-6" aria-labelledby={titleId} data-testid="app-notifications">
        <h2 id={titleId} className={HEADING_CLASS}>{t('devices.push.title')}</h2>
        <p className={NOTE_CLASS}>{t('devices.push.installFirst')}</p>
      </section>
    );
  }

  const enable = async () => {
    setBusy(true);
    setTested(false);
    try {
      // Asked first, inside the tap: iOS allows the question only then.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const key = answerOf(await callApi({ type: PUSH_KEY_TYPE }, { reportError: false }));
      if (typeof key.public_key !== 'string') throw new Error('no key');
      const manager = (await registration()).pushManager;
      // A subscription made with another key (an older one) cannot be reused.
      await (await manager.getSubscription())?.unsubscribe();
      const subscription = await manager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(key.public_key),
      });
      const keys = subscription.toJSON().keys ?? {};
      const answer = answerOf(
        await callApi(
          {
            type: PUSH_SUBSCRIBE_TYPE,
            endpoint: subscription.endpoint,
            p256dh: keys.p256dh ?? '',
            auth: keys.auth ?? '',
            label: subscriptionLabel(navigator.userAgent),
          },
          { reportError: false },
        ),
      );
      setStatus(answer.subscribed === true ? 'on' : 'failed');
    } catch {
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setTested(false);
    try {
      const subscription = await (await registration()).pushManager.getSubscription();
      if (subscription) {
        await callApi({ type: PUSH_UNSUBSCRIBE_TYPE, endpoint: subscription.endpoint }, { reportError: false });
        await subscription.unsubscribe();
      }
      setStatus('off');
    } catch {
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const subscription = await (await registration()).pushManager.getSubscription();
      if (!subscription) throw new Error('not subscribed');
      await callApi({ type: PUSH_TEST_TYPE, endpoint: subscription.endpoint }, { reportError: false, throwOnError: true });
      setTested(true);
    } catch {
      setStatus('failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-6" aria-labelledby={titleId} data-testid="app-notifications">
      <h2 id={titleId} className={HEADING_CLASS}>{t('devices.push.title')}</h2>
      <ul className={SURFACE_CLASS}>
        <Row
          title={t('devices.push.enable')}
          description={t('devices.push.enableHint')}
          control={
            <Switch
              checked={status === 'on'}
              onChange={(on) => void (on ? enable() : disable())}
              label={t('devices.push.enable')}
              disabled={busy || !connected || status === 'checking' || status === 'denied'}
            />
          }
        />
      </ul>
      {status === 'on' ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 px-1">
          <button type="button" className="ui-button" disabled={busy} onClick={() => void test()}>
            {t('devices.push.test')}
          </button>
          {tested ? <span className="text-sm" role="status">{t('devices.push.testSent')}</span> : null}
        </div>
      ) : null}
      {status === 'denied' ? (
        <p className="mt-2 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.push.denied')}</p>
      ) : null}
      {status === 'failed' ? (
        <p className="mt-2 px-1 text-xs text-[color:var(--ui-warning)]" role="alert">{t('devices.push.failed')}</p>
      ) : null}
    </section>
  );
}
