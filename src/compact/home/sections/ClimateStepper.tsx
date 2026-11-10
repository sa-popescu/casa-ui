// The set point of a climate tile, with a step either way.
import { Minus, Plus } from 'lucide-react';
import { announcePolite } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { Widget } from '../../../types/dashboardModels';
import type { HomeTile } from '../homeViewModel';

// The set point with a step either way. The new value is said once, through
// the app's one live region, when a step is taken; a live region on every
// stepper would also speak each time Home Assistant reports a change.
export function ClimateStepper({
  tile,
  onStep,
  disabled = false,
}: {
  tile: HomeTile;
  onStep: (widget: Widget, next: number) => void;
  // Home Assistant is not answering: the set point shows, the steps wait.
  disabled?: boolean;
}) {
  const { t, formatNumber } = useI18n();
  const setpoint = tile.presentation.setpoint;
  if (setpoint === undefined) return null;
  const step = tile.presentation.setpointStep && tile.presentation.setpointStep > 0 ? tile.presentation.setpointStep : 0.5;
  const { setpointMin, setpointMax } = tile.presentation;
  const degrees = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}°`;
  const stepTo = (next: number) => {
    onStep(tile.widget, next);
    announcePolite(t('compact.home.setpointAnnounce', { name: tile.presentation.name, value: degrees(next) }));
  };
  return (
    <>
      <button
        type="button"
        className="cx-stepper-button"
        aria-label={t('compact.home.setpointDown', { name: tile.presentation.name })}
        disabled={disabled || (setpointMin !== undefined && setpoint - step < setpointMin)}
        onClick={() => stepTo(setpoint - step)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <span className="cx-stepper-value">{degrees(setpoint)}</span>
      <button
        type="button"
        className="cx-stepper-button"
        aria-label={t('compact.home.setpointUp', { name: tile.presentation.name })}
        disabled={disabled || (setpointMax !== undefined && setpoint + step > setpointMax)}
        onClick={() => stepTo(setpoint + step)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </>
  );
}
