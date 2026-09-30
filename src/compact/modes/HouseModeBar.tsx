import { useCallback, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { announcePolite, SectionHeader } from '../../components/compact';
import SettingsConfirmDialog from '../../components/settings/SettingsConfirmDialog';
import { useHaEntityStore } from '../../context/HaDataContext';
import { useI18n } from '../../i18n/I18nProvider';
import { useHouseModes, type HouseModesCaller } from '../../hooks/useHouseModes';
import { houseModeNeedsConfirmation, type HouseMode } from '../../services/houseModes';
import { publishToast } from '../shell/toastBus';
import { houseModeErrorToastDraft, houseModeToastDraft } from './houseModeToast';
import { HOUSE_MODE_ICON_COMPONENTS } from './modeIcons';
import './modes.css';

/**
 * Everything the mode row needs; it reads and runs the modes itself, so it can
 * sit anywhere on Home (or another page) inside the app's providers.
 */
export type HouseModeBarProps = {
  /** The board's Home Assistant websocket caller (connection.callHaApi). */
  callApi: HouseModesCaller | undefined;
  /** Home Assistant is connected; while it is not, the buttons are disabled. */
  connected: boolean;
  /**
   * Keeps the "House mode" heading for screen readers only, for a layout
   * that already says what the row is. Visible by default.
   */
  hideTitle?: boolean;
};

function friendlyName(entity: { rawAttributes?: Record<string, unknown> } | undefined, entityId: string) {
  const name = entity?.rawAttributes?.friendly_name;
  return typeof name === 'string' && name.trim() ? name.trim() : entityId;
}

/**
 * One tap puts the house into a mode. The mode the house is in is pressed;
 * modes that turn climate off ask first (modes never unlock). The outcome is a
 * toast, naming what did not work. Nothing shows without the integration's
 * modes (an older install, or no connection yet).
 */
export function HouseModeBar({ callApi, connected, hideTitle = false }: HouseModeBarProps) {
  const { t } = useI18n();
  const store = useHaEntityStore();
  const { snapshot, status, activeModeId, activatingId, activate } = useHouseModes({ callApi, connected });
  const [confirming, setConfirming] = useState<HouseMode | null>(null);

  const run = useCallback(
    async (mode: HouseMode) => {
      const outcome = await activate(mode.id);
      const draft = outcome.status === 'done'
        ? houseModeToastDraft(outcome.result, mode.name, (entityId) => friendlyName(store.getEntity(entityId), entityId), t)
        : houseModeErrorToastDraft(mode.id, mode.name, outcome.reason, t);
      // Without the shell's toasts (a page drawn on its own), still say it.
      if (!publishToast(draft)) announcePolite([draft.title, draft.message].filter(Boolean).join('. '));
    },
    [activate, store, t],
  );

  if (status !== 'ready' || !snapshot || snapshot.modes.length === 0) return null;

  const choose = (mode: HouseMode) => {
    if (houseModeNeedsConfirmation(mode)) {
      setConfirming(mode);
      return;
    }
    void run(mode);
  };

  // The only reason to ask (modes never unlock).
  const reasons = confirming ? [t('houseModes.confirm.climateOff')] : [];

  return (
    <section className="cx-home-group cx-modes" aria-labelledby="cx-home-modes">
      {hideTitle ? (
        <h2 id="cx-home-modes" className="sr-only">{t('houseModes.bar.title')}</h2>
      ) : (
        <SectionHeader id="cx-home-modes" title={t('houseModes.bar.title')} />
      )}
      <div className="cx-modes__row" role="group" aria-labelledby="cx-home-modes">
        {snapshot.modes.map((mode) => {
          const busy = activatingId === mode.id;
          const Icon = busy ? LoaderCircle : HOUSE_MODE_ICON_COMPONENTS[mode.icon];
          return (
            <button
              key={mode.id}
              type="button"
              className="cx-mode"
              aria-pressed={activeModeId === mode.id}
              aria-busy={busy || undefined}
              disabled={!connected}
              onClick={() => choose(mode)}
            >
              <Icon size={18} strokeWidth={2} aria-hidden="true" className={busy ? 'cx-mode__spinner' : undefined} />
              <span className="cx-mode__name">{mode.name}</span>
            </button>
          );
        })}
      </div>
      <SettingsConfirmDialog
        isOpen={confirming !== null}
        title={confirming ? t('houseModes.confirm.title', { name: confirming.name }) : ''}
        description={reasons.join(' ')}
        confirmLabel={t('houseModes.confirm.activate')}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          const mode = confirming;
          setConfirming(null);
          if (mode) void run(mode);
        }}
      />
    </section>
  );
}

export default HouseModeBar;
