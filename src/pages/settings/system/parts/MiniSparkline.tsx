// The trend of a reading over its last samples, or a note when there are
// too few of them to draw a line.

import { useMemo } from 'react';
import { useI18n } from '../../../../i18n/I18nProvider';
import { Sparkline } from '../../../../components/ui/sparkline/Sparkline';

export function MiniSparkline({ data }: { data: number[] }) {
  const { t } = useI18n();
  const values = useMemo(() => data.slice(-24), [data]);
  if (values.length < 2) {
    return (
      <div className="flex h-full w-full items-center justify-center rounded-lg bg-[color:var(--ui-surface-glass)] text-[11px] font-medium text-[color:var(--ui-text-secondary)]">
        {t('settings.system.insufficientData')}
      </div>
    );
  }
  return <Sparkline values={values} />;
}
