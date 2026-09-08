import React from 'react';
import { motion } from 'framer-motion';
import { Download, FileText } from 'lucide-react';
import { DetailScaffold, IntervalKey } from './shared';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';

// Dates are kept as ISO values so the list can render them in the active locale.
const PDF_REPORTS: Array<{ id: string; nameKey: TranslationKey; date: string }> = [
  { id: 'pdf-1', nameKey: 'consumption.report.item.marchConsumption', date: '2026-03-31' },
  { id: 'pdf-2', nameKey: 'consumption.report.item.waterEfficiency', date: '2026-03-28' },
  { id: 'pdf-3', nameKey: 'consumption.report.item.gasWeekly', date: '2026-03-27' },
  { id: 'pdf-4', nameKey: 'consumption.report.item.energyBalance', date: '2026-03-25' },
  { id: 'pdf-5', nameKey: 'consumption.report.item.tariffComparison', date: '2026-03-21' },
];

export function ReportDetail({
  title,
  interval: _interval,
  onIntervalChange: _onIntervalChange,
  onBack,
}: {
  title: string;
  interval: IntervalKey;
  onIntervalChange: (value: IntervalKey) => void;
  onBack: () => void;
}) {
  const { t, formatDate } = useI18n();

  const reports = React.useMemo(
    () =>
      PDF_REPORTS.map((report) => ({
        id: report.id,
        name: t(report.nameKey),
        date: formatDate(new Date(`${report.date}T00:00:00`), {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
      })),
    [formatDate, t],
  );

  const left = (
    <div className="relative h-full w-full overflow-hidden rounded-[1.5rem] bg-[#07131f] bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.2)_0%,#07131f_74%)]">
      <div className="absolute inset-0 bg-[linear-gradient(145deg,rgba(255,255,255,0.07)_0%,rgba(255,255,255,0.02)_44%,rgba(15,23,42,0.22)_100%)]" />

      <motion.div
        className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-[2rem] border border-white/20 bg-white/10 backdrop-blur-xl"
        animate={{ boxShadow: ['0 0 0 rgba(56,189,248,0)', '0 0 40px rgba(56,189,248,0.38)', '0 0 0 rgba(56,189,248,0)'] }}
        transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
      >
        <div className="flex h-full w-full items-center justify-center text-sky-200">
          <FileText size={112} />
        </div>
      </motion.div>

      <p className="absolute bottom-6 left-6 text-sm text-white/65">{t('consumption.report.archive')}</p>
    </div>
  );

  const right = (
    <div className="rounded-[2rem] border border-[color:var(--ui-border)] bg-[color:var(--ui-bg-elevated)] p-5 backdrop-blur-2xl shadow-[var(--ui-shadow-card)]">
      <p className="mb-4 text-sm font-medium uppercase tracking-[0.14em] text-[color:var(--ui-text-tertiary)]">{t('consumption.report.availablePdf')}</p>
      <div className="space-y-3">
        {reports.map((report) => (
          <button
            key={report.id}
            type="button"
            className="w-full rounded-2xl border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] px-4 py-3 text-left transition-colors hover:bg-[color:var(--ui-fill-secondary)]"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[color:var(--ui-text-primary)]">{report.name}</p>
                <p className="text-xs text-[color:var(--ui-text-tertiary)]">{report.date}</p>
              </div>
              <Download size={16} className="text-[color:var(--ui-text-secondary)]" />
            </div>
          </button>
        ))}
      </div>
    </div>
  );

  return <DetailScaffold title={title} onBack={onBack} left={left} right={right} />;
}

export default ReportDetail;
