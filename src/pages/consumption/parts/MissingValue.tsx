/**
 * The marker the Consumption page writes where a reading is missing, with its
 * spoken label.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import { EMPTY_VALUE } from '../consumptionFormat';

export function MissingValue() {
  const { t } = useI18n();
  return (
    <span title={t('consumption.value.notMeasured')} aria-label={t('consumption.value.notMeasured')}>
      {EMPTY_VALUE}
    </span>
  );
}
