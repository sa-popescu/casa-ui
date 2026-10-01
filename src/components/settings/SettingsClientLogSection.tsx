import { useState } from 'react';
import { Copy, LoaderCircle, RefreshCw, ScrollText } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { ClientLogEntry } from '../../services/clientLogProtocol';
import { ClientLogEntryRow } from './ClientLogEntryRow';
import {
  copyText,
  formatClientLogEntry,
  useClientLogListing,
  type ClientLogApiCaller,
  type ClientLogListingState,
} from './clientLogModel';

// Keys that survive a refresh, so an opened report stays open when newer ones
// arrive above it. Reports of one call share their arrival time.
function entryKeys(entries: ClientLogEntry[]): Array<[string, ClientLogEntry]> {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const base = `${entry.receivedAt}|${entry.kind}|${entry.first_seen}|${entry.message}`;
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    return [`${base}|${occurrence}`, entry];
  });
}

const STATUS_MESSAGES: Record<Exclude<ClientLogListingState['status'], 'ready'>, TranslationKey> = {
  loading: 'settings.clientLog.loading',
  offline: 'settings.clientLog.offline',
  unsupported: 'settings.clientLog.unsupported',
  unauthorized: 'settings.clientLog.unauthorized',
  error: 'settings.clientLog.error',
};

/**
 * "Jurnal Casa UI": the errors Casa UI reported from the devices of the house
 * since Home Assistant started (casaui/client_log/list), for administrators,
 * on the Advanced page. Each report is also in Home Assistant's own log.
 */
export default function SettingsClientLogSection({
  connected,
  callApi,
}: {
  connected: boolean;
  callApi?: ClientLogApiCaller;
}) {
  const { t } = useI18n();
  const { state, refresh } = useClientLogListing({ connected, callApi });
  const [copyAllState, setCopyAllState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const entries = state.status === 'ready' ? state.listing.entries : [];
  const throttled = state.status === 'ready' ? state.listing.totals.throttled : 0;
  const busy = state.status === 'loading' || (state.status === 'ready' && state.refreshing);

  const copyAll = async () => {
    const copied = await copyText(entries.map(formatClientLogEntry).join('\n\n'));
    setCopyAllState(copied ? 'copied' : 'failed');
  };

  return (
    <section className="dashboard-content-surface rounded-xl p-5 sm:p-6" aria-labelledby="settings-client-log-title">
      <div className="flex items-start gap-4">
        <ScrollText size={21} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--ui-text-secondary)]" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h2 id="settings-client-log-title" className="pt-2.5 font-semibold">
              {t('settings.clientLog.title')}
            </h2>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => void copyAll()}
                disabled={entries.length === 0}
                aria-label={t('settings.clientLog.copyAll')}
                title={t('settings.clientLog.copyAll')}
                className="ui-control flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-50"
              >
                <Copy size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void refresh()}
                disabled={busy}
                aria-label={t('settings.clientLog.refresh')}
                title={t('settings.clientLog.refresh')}
                className="ui-control flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-50"
              >
                <RefreshCw size={16} aria-hidden="true" className={busy ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>
          <p className="mt-1 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
            {t('settings.clientLog.description')}
          </p>
          {copyAllState !== 'idle' ? (
            <p role="status" className="mt-2 text-xs font-medium text-[color:var(--ui-text-secondary)]">
              {t(copyAllState === 'copied' ? 'settings.clientLog.copied' : 'settings.clientLog.copyFailed')}
            </p>
          ) : null}

          {state.status !== 'ready' ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-[color:var(--ui-text-secondary)]" aria-live="polite">
              {state.status === 'loading' ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : null}
              {t(STATUS_MESSAGES[state.status])}
            </p>
          ) : entries.length === 0 ? (
            <p className="mt-4 text-sm text-[color:var(--ui-text-secondary)]">{t('settings.clientLog.empty')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-[color:var(--ui-separator)]">
              {entryKeys(entries).map(([key, entry]) => (
                <ClientLogEntryRow key={key} entry={entry} />
              ))}
            </ul>
          )}
          {throttled > 0 ? (
            <p className="mt-3 text-xs text-[color:var(--ui-text-tertiary)]">
              {t('settings.clientLog.throttled', { count: throttled })}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
