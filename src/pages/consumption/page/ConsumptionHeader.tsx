/**
 * The Consumption page's header: its title, the disclaimer, the status line
 * and, on a phone in edit mode, the button that reopens the editor sheet.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import type { ConsumptionCardId } from '../../../services/consumptionTypes';
import type { SmartInsight, SmartInsightVisual } from './smartInsightModel';
import { SmartInsightLine } from './SmartInsightLine';

export function ConsumptionHeader({
  smartInsight,
  smartInsightVisual,
  reopenEditorSheet,
  selectedCardId,
  hasAnyReading,
}: {
  smartInsight: SmartInsight;
  smartInsightVisual: SmartInsightVisual;
  reopenEditorSheet?: () => void;
  selectedCardId: ConsumptionCardId | null;
  hasAnyReading: boolean;
}) {
  const { t } = useI18n();
  return (
    <header>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="dashboard-page-title">{t('consumption.page.title')}</h1>
      </div>
      <p className="mt-2 max-w-3xl text-xs leading-relaxed text-[color:var(--ui-text-tertiary)] sm:text-sm">
        {t('consumption.page.disclaimer')}
      </p>
      <SmartInsightLine smartInsight={smartInsight} smartInsightVisual={smartInsightVisual} />
      {reopenEditorSheet && !selectedCardId && hasAnyReading ? (
        <button
          type="button"
          onClick={reopenEditorSheet}
          className="ui-button mt-4 min-h-11 px-4 text-sm font-medium"
        >
          {t('consumption.setup.action')}
        </button>
      ) : null}
    </header>
  );
}
