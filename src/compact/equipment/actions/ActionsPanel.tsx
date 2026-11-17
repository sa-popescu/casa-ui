import { useId, useState } from 'react';
import { Lock } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { useHaServices } from '../../shell/HaApiContext';
import { publishToast } from '../../shell/toastBus';
import type { BlockProps } from '../appliances/applianceBlocks';
import { ConfirmBar } from '../appliances/applianceControls';
import { profileIcon } from '../appliances/profileIcons';
import { useProfileText } from '../appliances/useProfileText';
import { actionCall, checkAction, mayPress, needsConfirmation, type ActionCheck, type ResolvedAction } from './actionModel';

type Refusal = Extract<ActionCheck, { ok: false }>['reason'];

// Why an action cannot be sent, said under it. While Home Assistant has not
// listed its services yet the button just waits.
const REASONS: Record<Refusal, TranslationKey | null> = {
  checking: null,
  targetMissing: 'equipment.actions.reason.targetMissing',
  unavailable: 'equipment.actions.reason.unavailable',
  serviceMissing: 'equipment.actions.reason.serviceMissing',
  dataChanged: 'equipment.actions.reason.dataChanged',
};

const keyOf = (resolved: ResolvedAction) => `${resolved.source}:${resolved.action.id}`;

/**
 * The appliance's actions, a button each (actions/actionModel.ts). One kept
 * for administrators is shown to them alone; one that cannot be sent says
 * why. Each is checked again as it is pressed, against what Home Assistant
 * lists then, and asks first when it says so or calls a cover.
 */
export function ActionsPanel({ appliance, states, run, isHaAdmin = false }: BlockProps) {
  const { t } = useI18n();
  const text = useProfileText();
  const services = useHaServices();
  const titleId = useId();
  const [asking, setAsking] = useState<string | null>(null);
  const shown = appliance.actions.filter((resolved) => mayPress(resolved.action, isHaAdmin));
  if (shown.length === 0) return null;
  const askingAction = shown.find((resolved) => keyOf(resolved) === asking);

  const send = async (resolved: ResolvedAction) => {
    setAsking(null);
    if (!mayPress(resolved.action, isHaAdmin)) return;
    const name = text(resolved.action.label);
    const check = checkAction(resolved, services, states);
    if (!check.ok) {
      const reason = REASONS[check.reason];
      publishToast({
        tone: 'failure',
        title: t('equipment.actions.notSent', { name }),
        message: reason ? t(reason) : undefined,
        dedupeKey: `equipment-action-${keyOf(resolved)}`,
        group: 'equipment-command',
      });
      return;
    }
    const call = actionCall(resolved);
    // A failure is said by run itself.
    if (await run(call.domain, call.service, call.data)) {
      publishToast({ tone: 'success', title: t('equipment.actions.sent', { name }), dedupeKey: `equipment-action-sent-${keyOf(resolved)}`, group: 'equipment-command' });
    }
  };

  return (
    <section className="cx-eq-panel" aria-labelledby={titleId} data-testid="appliance-actions">
      <h2 id={titleId} className="cx-eq-panel__title">{t('equipment.actions.title')}</h2>
      <div className="cx-eq-actions">
        {shown.map((resolved) => {
          const key = keyOf(resolved);
          const check = checkAction(resolved, services, states);
          const reason = check.ok ? null : REASONS[check.reason];
          const Icon = profileIcon(resolved.action.icon);
          const reasonId = `${titleId}-${key}`;
          return (
            <div key={key} className="cx-eq-action">
              <button
                type="button"
                className="cx-eq-action__button"
                disabled={!check.ok}
                aria-describedby={reason ? reasonId : undefined}
                onClick={() => (needsConfirmation(resolved) ? setAsking(key) : void send(resolved))}
              >
                <span className="cx-eq-action__icon">
                  <Icon size={19} aria-hidden="true" />
                </span>
                <span className="cx-eq-action__text">
                  <span className="cx-eq-action__label">{text(resolved.action.label)}</span>
                  {resolved.action.who === 'admins' ? (
                    <span className="cx-eq-action__who">
                      <Lock size={12} aria-hidden="true" />
                      {t('equipment.actions.adminsOnly')}
                    </span>
                  ) : null}
                </span>
              </button>
              {reason ? <span id={reasonId} className="cx-eq-action__reason">{t(reason)}</span> : null}
            </div>
          );
        })}
      </div>
      {askingAction ? (
        <ConfirmBar
          text={t('equipment.actions.confirm', { name: text(askingAction.action.label) })}
          confirmLabel={t('equipment.actions.send')}
          onConfirm={() => void send(askingAction)}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </section>
  );
}
