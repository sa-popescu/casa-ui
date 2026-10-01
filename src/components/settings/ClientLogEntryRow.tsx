import { useId, useState } from 'react';
import { AlertCircle, AlertTriangle, ChevronDown, Copy } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { ClientLogEntry } from '../../services/clientLogProtocol';
import { copyText, formatClientLogEntry } from './clientLogModel';

function formatTime(value: string, locale: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** One report: when, where, what; the details and the stack when opened. */
export function ClientLogEntryRow({ entry }: { entry: ClientLogEntry }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const detailsId = useId();
  const isError = entry.level === 'error';
  const LevelIcon = isError ? AlertCircle : AlertTriangle;
  const origin = entry.device ?? entry.userName ?? t('settings.clientLog.unknownDevice');

  const copy = async () => {
    setCopyState((await copyText(formatClientLogEntry(entry))) ? 'copied' : 'failed');
  };

  const details: Array<[TranslationKey, string]> = [
    ['settings.clientLog.detail.page', entry.route],
    ['settings.clientLog.detail.browser', entry.user_agent],
    ['settings.clientLog.detail.version', entry.version],
    ['settings.clientLog.detail.user', entry.userName ?? '—'],
    ['settings.clientLog.detail.firstSeen', formatTime(entry.first_seen, locale)],
    ['settings.clientLog.detail.lastSeen', formatTime(entry.last_seen, locale)],
  ];

  return (
    <li className="py-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 w-full items-start gap-3 rounded-lg py-2 text-left"
      >
        <span className={`mt-0.5 shrink-0 ${isError ? 'text-[color:var(--ui-danger)]' : 'text-[color:var(--ui-warning)]'}`}>
          <LevelIcon size={18} aria-hidden="true" />
          <span className="sr-only">{t(isError ? 'settings.clientLog.level.error' : 'settings.clientLog.level.warning')}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-[color:var(--ui-text-secondary)]">
            <time dateTime={entry.receivedAt}>{formatTime(entry.receivedAt, locale)}</time>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate">{origin}</span>
          </span>
          <span className="mt-0.5 block text-sm font-semibold">
            {t(`settings.clientLog.kind.${entry.kind}` as TranslationKey)}
            {entry.count > 1 ? <span className="ml-1.5 font-normal text-[color:var(--ui-text-secondary)]">×{entry.count}</span> : null}
          </span>
          <span className="mt-0.5 line-clamp-2 block break-words text-sm text-[color:var(--ui-text-secondary)]">
            {entry.message}
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`mt-0.5 shrink-0 text-[color:var(--ui-text-tertiary)] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? (
        <div id={detailsId} className="pb-3 pl-8">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            {details.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[color:var(--ui-text-tertiary)]">{t(label)}</dt>
                <dd className="break-words text-[color:var(--ui-text-secondary)]">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs font-semibold text-[color:var(--ui-text-secondary)]">
            {t('settings.clientLog.detail.stack')}
          </p>
          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[color:var(--ui-surface-secondary)] p-3 font-mono text-[11px] leading-5 text-[color:var(--ui-text-secondary)]">
            {entry.stack ?? t('settings.clientLog.detail.noStack')}
          </pre>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void copy()} className="ui-button">
              <Copy size={16} aria-hidden="true" />
              {t('settings.clientLog.copy')}
            </button>
            {copyState !== 'idle' ? (
              <span role="status" className="text-xs text-[color:var(--ui-text-secondary)]">
                {t(copyState === 'copied' ? 'settings.clientLog.copied' : 'settings.clientLog.copyFailed')}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}
