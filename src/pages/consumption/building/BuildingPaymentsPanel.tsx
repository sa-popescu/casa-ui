/**
 * The payments part of the building account: the receipts the portal lists,
 * each with its number, date and amount, or a line saying there are none.
 */
import { Receipt } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { BuildingPayment } from '../../../services/consumptionTypes';
import { formatMonetaryAmount, formatPortalDate } from '../consumptionFormat';
import { MissingValue } from '../parts/MissingValue';

export function BuildingPaymentsPanel({ payments }: { payments: BuildingPayment[] }) {
  const { t, formatNumber, formatDate } = useI18n();

  return (
    <div className="rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] p-4 sm:p-5">
      <div className="flex items-center gap-2.5">
        <Receipt size={16} className="shrink-0 text-[color:var(--ui-text-tertiary)]" aria-hidden="true" />
        <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-[color:var(--ui-text-tertiary)]">
          {t('consumption.building.payments.title')}
        </p>
      </div>

      {payments.length === 0 ? (
        <p className="mt-3 text-sm leading-relaxed text-[color:var(--ui-text-secondary)]">
          {t('consumption.building.payments.empty')}
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {payments.map((payment, index) => (
            <li
              key={payment.receiptNumber ?? `payment-${index}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-[color:var(--ui-border)] bg-[color:var(--ui-bg-elevated)] px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[color:var(--ui-text-primary)]">
                  {payment.receiptNumber === null ? (
                    <MissingValue />
                  ) : (
                    t('consumption.building.payments.receipt', { number: payment.receiptNumber })
                  )}
                </p>
                <p className="mt-0.5 text-xs text-[color:var(--ui-text-tertiary)]">
                  {payment.date === null ? <MissingValue /> : formatPortalDate(formatDate, payment.date)}
                </p>
              </div>
              <p className="shrink-0 text-sm font-semibold tabular-nums text-[color:var(--ui-text-primary)]">
                {payment.amount === null ? (
                  <MissingValue />
                ) : (
                  formatMonetaryAmount(formatNumber, payment.amount)
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
