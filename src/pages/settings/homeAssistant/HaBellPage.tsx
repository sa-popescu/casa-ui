// The notifications of Home Assistant's bell (new devices found, a failed
// sign-in, an integration that asks for something), dismissed one by one or
// all at once.

import { HA_ADMIN_NOTIFICATIONS_TYPE, HA_ADMIN_NOTIFICATION_DISMISS_TYPE, parseHaNotifications } from '../../../services/haAdminProtocol';
import { useI18n } from '../../../i18n/I18nProvider';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton, useHaDateTime } from './HaAdminParts';
import { plainRepairText } from './HaRepairsPage';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const NOTIFICATIONS_MESSAGE = { type: HA_ADMIN_NOTIFICATIONS_TYPE };

export function HaBellPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, NOTIFICATIONS_MESSAGE, parseHaNotifications);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const dateTime = useHaDateTime();

  if (state.status !== 'ready') return <HaAdminStatusNotice status={state.status} />;

  const dismiss = async (notificationId: string) => {
    const answer = await action.run(
      notificationId,
      { type: HA_ADMIN_NOTIFICATION_DISMISS_TYPE, notification_id: notificationId },
      null,
    );
    if (answer !== undefined) await refresh();
  };

  return (
    <div className="space-y-3">
      <HaListHeader
        text={
          state.value.length === 0
            ? t('haSettings.bell.none')
            : t('haSettings.bell.summary', { count: state.value.length })
        }
        busy={state.refreshing}
        onRefresh={() => void refresh()}
      >
        {state.value.length > 1 ? (
          <HaSmallButton busy={action.busyKey === '*'} onClick={() => void dismiss('*')}>
            {t('haSettings.bell.dismissAll')}
          </HaSmallButton>
        ) : null}
      </HaListHeader>
      <HaAdminFeedbackLine feedback={action.feedback} />
      {state.value.length > 0 ? (
        <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
          {state.value.map((item) => (
            <li key={item.notificationId} className="space-y-2 px-4 py-3.5">
              <p className="text-sm font-medium">{item.title ?? t('haSettings.bell.untitled')}</p>
              {item.createdAt ? (
                <p className="text-xs text-[color:var(--ui-text-secondary)]">{dateTime(item.createdAt)}</p>
              ) : null}
              <p className="whitespace-pre-line text-sm leading-6 text-[color:var(--ui-text-secondary)]">
                {plainRepairText(item.message)}
              </p>
              <HaSmallButton busy={action.busyKey === item.notificationId} onClick={() => void dismiss(item.notificationId)}>
                {t('haSettings.bell.dismiss')}
              </HaSmallButton>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
