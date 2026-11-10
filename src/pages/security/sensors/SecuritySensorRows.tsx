/**
 * The rows of a sensor list: one per sensor, with what it is, its name and
 * its reading. Drawn by the overview list and by the page of all sensors.
 */
import { useI18n } from '../../../i18n/I18nProvider';
import { cn } from '../../../utils/cn';
import type { SecuritySensorEntry } from '../securityTypes';
import { SENSOR_TONE_CLASSES, resolveSensorRowIcon, resolveSensorStateIcon } from './sensorPresentation';

export function SecuritySensorRows({ sensors, limitOnMobile = false }: {
  sensors: SecuritySensorEntry[];
  limitOnMobile?: boolean;
}) {
  const { t } = useI18n();

  if (sensors.length === 0) {
    return <div className="dashboard-content-surface-soft rounded-xl px-4 py-3 text-sm text-[color:var(--ui-text-secondary)]">{t('security.sensors.empty')}</div>;
  }

  return sensors.map((sensor, index) => {
    const { status } = sensor;
    const Icon = resolveSensorRowIcon(status);
    const StateIcon = resolveSensorStateIcon(status);
    const toneClasses = SENSOR_TONE_CLASSES[status.tone] ?? SENSOR_TONE_CLASSES.neutral;
    const isUnavailable = status.condition === 'unavailable';
    return (
      <div
        key={sensor.entityId}
        className={cn(
          'dashboard-content-surface-soft rounded-xl px-4 py-3',
          toneClasses.row,
          limitOnMobile && index >= 5 ? 'hidden sm:block' : '',
        )}
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)]"><Icon className="h-4.5 w-4.5 text-[color:var(--ui-text-secondary)]" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p
              className={cn('truncate text-sm font-semibold', isUnavailable ? 'text-[color:var(--ui-text-secondary)]' : 'text-[color:var(--ui-text-primary)]')}
              title={sensor.name}
            >
              {sensor.name}
            </p>
          </div>
          <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold', toneClasses.pill)}>
            <StateIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {t(status.labelKey)}
          </span>
        </div>
      </div>
    );
  });
}
