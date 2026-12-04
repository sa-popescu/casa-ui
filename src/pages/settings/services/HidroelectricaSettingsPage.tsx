// Accounts and services › Hidroelectrica: what the Hidroelectrica integration
// reads for each contract (balance, invoices, the meter's index), and the
// index sent from here while the supplier's reading window is open. The
// account itself (sign-in, licence) stays in that integration, which runs in
// Home Assistant; this page only reads its entities and presses its button.

import { useId, useState } from 'react';
import { ExternalLink, Plus, Send } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { findMeterSubmission } from '../../../compact/detail/meterSubmission';
import {
  hasHidroelectrica,
  hidroelectricaTone,
  readHidroelectricaAccounts,
  type HidroelectricaAccount,
} from '../../../services/hidroelectricaAccounts';
import { STATUS_DOT } from '../statusTone';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaSmallButton } from '../homeAssistant/HaAdminParts';
import { haSettingsPageRoute } from '../homeAssistant/haSettingsRoutes';

const INPUT_CLASS = 'ui-input h-11 w-full rounded-xl px-3 text-sm outline-none';
const PRIMARY_CLASS =
  'ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50';
const SHOWN_INVOICES = 6;

type Feedback = { tone: 'ok' | 'danger'; text: string } | null;

function errorText(error: unknown): string | null {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return ((error as { message: string }).message || '').trim() || null;
  }
  return null;
}

function IndexForm({ account, house }: { account: HidroelectricaAccount; house: SettingsHouse }) {
  const { t, formatNumber } = useI18n();
  const id = useId();
  const meter = account.sendIndexEntityId ? findMeterSubmission(account.sendIndexEntityId, house.states) : null;
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  if (!account.sendIndexEntityId || !meter) return null;

  const windowClosed = meter.windowOpen === false;
  const send = async () => {
    const value = Number(draft.replace(/\s/g, '').replace(',', '.'));
    if (!draft.trim() || !Number.isFinite(value) || value < 0) {
      setFeedback({ tone: 'danger', text: t('detailDevices.meter.invalid') });
      return;
    }
    if (meter.lastReading !== undefined && value < meter.lastReading) {
      setFeedback({ tone: 'danger', text: t('detailDevices.meter.belowLast', { last: String(meter.lastReading) }) });
      return;
    }
    if (!house.callApi || !house.connected) {
      setFeedback({ tone: 'danger', text: t('hidroelectrica.sendFailed') });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await house.callApi(
        {
          type: 'call_service',
          domain: 'input_number',
          service: 'set_value',
          service_data: { entity_id: meter.indexEntityId, value },
        },
        { reportError: false, throwOnError: true },
      );
      await house.callApi(
        { type: 'call_service', domain: 'button', service: 'press', service_data: { entity_id: account.sendIndexEntityId } },
        { reportError: false, throwOnError: true },
      );
      setDraft('');
      setFeedback({ tone: 'ok', text: t('hidroelectrica.sent', { index: formatNumber(value) }) });
    } catch (error) {
      const reason = errorText(error);
      setFeedback({
        tone: 'danger',
        text: reason ? t('detailDevices.detail.runRefused', { reason }) : t('hidroelectrica.sendFailed'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 pl-[1.375rem]">
      {!meter.index ? (
        <p className="text-xs text-[color:var(--ui-text-tertiary)]">
          {t('detailDevices.meter.missingHelper', { entity: meter.indexEntityId })}
        </p>
      ) : windowClosed ? (
        <p className="text-xs leading-5 text-[color:var(--ui-text-tertiary)]">
          {meter.windowPeriod
            ? t('detailDevices.meter.windowClosedPeriod', { period: meter.windowPeriod })
            : t('detailDevices.meter.windowClosed')}
        </p>
      ) : (
        <>
          <label className="block space-y-1.5" htmlFor={`${id}-index`}>
            <span className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('detailDevices.meter.label')}</span>
            <input
              id={`${id}-index`}
              className={INPUT_CLASS}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder={meter.lastReading !== undefined ? String(meter.lastReading) : undefined}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <HaSmallButton busy={busy} disabled={!draft.trim()} onClick={() => void send()}>
            <Send size={14} aria-hidden="true" />
            {t('detailDevices.meter.send')}
          </HaSmallButton>
        </>
      )}
      <HaAdminFeedbackLine feedback={feedback} />
    </div>
  );
}

export function HidroelectricaSettingsPage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t, formatNumber, formatDate } = useI18n();
  const accounts = readHidroelectricaAccounts(house.states);
  const installed = hasHidroelectrica(house.entityRegistry, house.states);

  const money = (value: number) => `${formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} lei`;
  const day = (value: string | null) => {
    if (!value) return '';
    const time = Date.parse(`${value}T12:00:00`);
    return Number.isFinite(time) ? formatDate(time, { day: 'numeric', month: 'long', year: 'numeric' }) : value;
  };

  if (!installed || accounts.length === 0) {
    return (
      <div className="space-y-3">
        <p className="dashboard-content-surface rounded-xl px-4 py-4 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
          {t('hidroelectrica.notInstalled')}
        </p>
        <button type="button" className={PRIMARY_CLASS} onClick={() => onNavigate(haSettingsPageRoute('add-integration'))}>
          <Plus size={16} aria-hidden="true" />
          {t('hidroelectrica.addIntegration')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {accounts.map((account) => {
          const tone = hidroelectricaTone(account);
          const latest = account.invoices[0];
          const lines = [
            account.unavailable
              ? t('hidroelectrica.unavailable')
              : account.overdue && account.overdueAmount !== null
                ? t('hidroelectrica.overdue', { amount: money(account.overdueAmount) })
                : account.balance !== null
                  ? [
                      t('hidroelectrica.balance', { amount: money(account.balance) }),
                      account.balanceStatus ?? '',
                      account.balanceState?.toLowerCase() === 'da' && account.balanceDueDate
                        ? t('hidroelectrica.dueDate', { date: day(account.balanceDueDate) })
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : '',
            latest && latest.amount !== null
              ? t('hidroelectrica.latestInvoice', {
                  amount: money(latest.amount),
                  date: day(latest.issued),
                  due: day(latest.due),
                })
              : '',
            account.lastIndex !== null
              ? t('hidroelectrica.index', {
                  index: formatNumber(account.lastIndex),
                  unit: account.unit,
                  date: day(account.lastIndexDate),
                })
              : '',
            account.yearConsumption !== null
              ? t('hidroelectrica.yearConsumption', { amount: formatNumber(account.yearConsumption), unit: account.unit })
              : '',
            account.readingOpen
              ? t('hidroelectrica.readingOpen')
              : account.readingPeriod
                ? t('hidroelectrica.readingPeriod', { period: account.readingPeriod })
                : '',
          ].filter(Boolean);
          return (
            <li key={account.prefix} className="space-y-3 px-4 py-3.5">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[tone]}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{t('hidroelectrica.contract', { contract: account.contract })}</p>
                  {lines.map((line) => (
                    <p key={line} className="mt-0.5 break-words text-sm text-[color:var(--ui-text-secondary)]">
                      {line}
                    </p>
                  ))}
                </div>
              </div>
              <IndexForm account={account} house={house} />
              {account.invoices.length > 0 ? (
                <div className="pl-[1.375rem]">
                  <p className="mb-1 text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('hidroelectrica.invoices')}</p>
                  <ul className="space-y-1">
                    {account.invoices.slice(0, SHOWN_INVOICES).map((invoice) => (
                      <li key={invoice.number} className="flex items-baseline justify-between gap-3 text-xs">
                        <span className="min-w-0 text-[color:var(--ui-text-secondary)]">
                          {[day(invoice.issued), invoice.kind].filter(Boolean).join(' · ')}
                        </span>
                        <span className="shrink-0 tabular-nums">{invoice.amount !== null ? money(invoice.amount) : '—'}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <button type="button" className={PRIMARY_CLASS} onClick={() => onNavigate(haSettingsPageRoute('integrations'))}>
        <ExternalLink size={16} aria-hidden="true" />
        {t('hidroelectrica.manage')}
      </button>
      <p className="px-1 text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('hidroelectrica.footer')}</p>
    </div>
  );
}
