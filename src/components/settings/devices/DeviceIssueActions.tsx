// What a device's page offers under "Needs attention" for its entities: the
// unavailable ones by name, with Reload the integration and Disable them, and
// the ones no integration provides any more, with Remove them (confirmed).
// Home Assistant answers these to administrators only; anyone else gets the
// failure line.

import { useState } from 'react';
import { EyeOff, RotateCw, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { HA_ADMIN_INTEGRATION_ACTION_TYPE } from '../../../services/haAdminProtocol';
import type { SettingsHaApiCaller } from '../../../pages/settings/settingsPageTypes';
import { SettingsConfirmDialog } from '../SettingsConfirmDialog';
import type { DeviceHealthEntityRef } from '../deviceHealthModel';

const SHOWN_NAMES = 5;

export type DeviceIssueHouse = {
  connected: boolean;
  callApi?: SettingsHaApiCaller;
};

type Feedback = { tone: 'ok' | 'danger'; text: string } | null;

export function DeviceEntityNames({ entities }: { entities: DeviceHealthEntityRef[] }) {
  const { t } = useI18n();
  if (entities.length === 0) return null;
  const shown = entities.slice(0, SHOWN_NAMES);
  const rest = entities.length - shown.length;
  return (
    <ul className="mt-2 space-y-0.5 text-xs leading-5 text-[color:var(--ui-text-primary)]">
      {shown.map((entity) => (
        <li key={entity.id} className="truncate">
          {entity.name}
          <span className="ml-1.5 text-[10px] text-[color:var(--ui-text-tertiary)]">{entity.id}</span>
        </li>
      ))}
      {rest > 0 ? (
        <li className="text-[color:var(--ui-text-secondary)]">{t('settings.devices.issue.andMore', { count: rest })}</li>
      ) : null}
    </ul>
  );
}

const ACTION_BUTTON =
  'ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50';

export function useDeviceIssueActions(house: DeviceIssueHouse | undefined) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const run = async (messages: Record<string, unknown>[], okText: string) => {
    if (!house?.callApi || !house.connected) {
      setFeedback({ tone: 'danger', text: t('settings.devices.action.failed') });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      for (const message of messages) {
        await house.callApi(message, { reportError: false, throwOnError: true });
      }
      setFeedback({ tone: 'ok', text: okText });
    } catch (error) {
      const detail = error instanceof Error && error.message.trim() ? error.message.trim() : '';
      setFeedback({ tone: 'danger', text: detail || t('settings.devices.action.failed') });
    } finally {
      setBusy(false);
    }
  };

  return { busy, feedback, run, available: Boolean(house?.callApi) };
}

export function UnavailableEntityActions({
  entities,
  configEntryId,
  actions,
}: {
  entities: DeviceHealthEntityRef[];
  configEntryId?: string;
  actions: ReturnType<typeof useDeviceIssueActions>;
}) {
  const { t } = useI18n();
  if (!actions.available || entities.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {configEntryId ? (
        <button
          type="button"
          disabled={actions.busy}
          onClick={() =>
            void actions.run(
              [{ type: HA_ADMIN_INTEGRATION_ACTION_TYPE, entry_id: configEntryId, action: 'reload' }],
              t('settings.devices.action.reloaded'),
            )
          }
          className={ACTION_BUTTON}
        >
          <RotateCw size={15} aria-hidden="true" />
          {t('settings.devices.action.reloadIntegration')}
        </button>
      ) : null}
      <button
        type="button"
        disabled={actions.busy}
        onClick={() =>
          void actions.run(
            entities.map((entity) => ({
              type: 'config/entity_registry/update',
              entity_id: entity.id,
              disabled_by: 'user',
            })),
            t('settings.devices.action.disabled', { count: entities.length }),
          )
        }
        className={ACTION_BUTTON}
      >
        <EyeOff size={15} aria-hidden="true" />
        {t('settings.devices.action.disableEntities', { count: entities.length })}
      </button>
    </div>
  );
}

export function OrphanedEntityActions({
  entities,
  actions,
}: {
  entities: DeviceHealthEntityRef[];
  actions: ReturnType<typeof useDeviceIssueActions>;
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  if (!actions.available || entities.length === 0) return null;
  return (
    <>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={actions.busy}
          onClick={() => setConfirming(true)}
          className={`${ACTION_BUTTON} text-[color:var(--ui-danger)]`}
        >
          <Trash2 size={15} aria-hidden="true" />
          {t('settings.devices.action.removeEntities', { count: entities.length })}
        </button>
      </div>
      <SettingsConfirmDialog
        isOpen={confirming}
        tone="danger"
        title={t('settings.devices.action.removeConfirmTitle')}
        description={t('settings.devices.action.removeConfirmBody', { count: entities.length })}
        confirmLabel={t('settings.devices.action.removeEntities', { count: entities.length })}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          void actions.run(
            entities.map((entity) => ({ type: 'config/entity_registry/remove', entity_id: entity.id })),
            t('settings.devices.action.removed', { count: entities.length }),
          );
        }}
      />
    </>
  );
}

export function DeviceIssueFeedback({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
    <p
      role="status"
      className={`mt-3 rounded-xl bg-[color:var(--ui-fill-tertiary)] px-4 py-3 text-sm ${
        feedback.tone === 'ok' ? 'text-[color:var(--ui-text-primary)]' : 'text-[color:var(--ui-danger)]'
      }`}
    >
      {feedback.text}
    </p>
  );
}
