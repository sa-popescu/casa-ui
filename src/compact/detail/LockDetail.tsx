import { DoorOpen, Lock, LockOpen, LoaderCircle, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { TileTone } from '../../components/compact';
import type { MockEntityState } from '../../types/ha';
import { DetailSection, ReadingList, type DetailReading } from './DetailParts';
import { describeLock, type LockDetailState, type LockSensors } from './lockModel';
import { SecurityActivity } from './SecurityActivity';
import { SecurityState } from './SecurityParts';
import type { DetailActivity } from './securityActivityModel';
import './security.css';

// Every action goes back to MainBoard's lock flow: unlocking and opening ask
// for the code or a confirmation there, exactly as from the full lock panel.
export type LockCommands = {
  onLock: () => void;
  onUnlock: () => void;
  onOpen: () => void;
};

const STATE_LOOK: Record<LockDetailState, { icon: LucideIcon; tone: TileTone }> = {
  locked: { icon: Lock, tone: 'power' },
  unlocked: { icon: LockOpen, tone: 'warning' },
  open: { icon: DoorOpen, tone: 'warning' },
  locking: { icon: LoaderCircle, tone: 'cool' },
  unlocking: { icon: LoaderCircle, tone: 'cool' },
  opening: { icon: LoaderCircle, tone: 'cool' },
  jammed: { icon: TriangleAlert, tone: 'warning' },
  unknown: { icon: Lock, tone: 'off' },
};

export function LockDetail({
  entityId,
  entity,
  sensors,
  commands,
  activity,
}: {
  entityId: string;
  entity: MockEntityState;
  // Battery and door, as findLockSensors found them on the lock's device.
  sensors: LockSensors;
  commands: LockCommands;
  // Who locked and unlocked it lately, from Home Assistant's logbook.
  activity?: DetailActivity;
}) {
  const { t } = useI18n();
  const lock = describeLock(entity);
  const look = STATE_LOOK[lock.state];
  const isMoving = lock.state === 'locking' || lock.state === 'unlocking' || lock.state === 'opening';

  const readings: DetailReading[] = [];
  if (sensors.door) {
    readings.push({
      entityId: sensors.door.entityId,
      label: t('detail.lock.door'),
      value: sensors.door.open ? t('detail.lock.doorOpen') : t('detail.lock.doorClosed'),
    });
  }
  if (sensors.battery) {
    readings.push({
      entityId: sensors.battery.entityId ?? `${entityId}#battery`,
      label: t('detail.lock.battery'),
      value: sensors.battery.low ? t('detail.lock.batteryLow', { level: sensors.battery.level }) : `${sensors.battery.level}%`,
    });
  }

  return (
    <>
      <SecurityState
        icon={look.icon}
        tone={look.tone}
        spinning={isMoving}
        alert={lock.state === 'jammed'}
        label={lock.state === 'jammed' ? t('detail.lock.jammedTitle') : t(lock.stateKey)}
        caption={
          lock.state === 'jammed'
            ? t('detail.lock.jammedHint')
            : lock.changedBy
              ? t('detail.security.changedBy', { name: lock.changedBy })
              : undefined
        }
      />

      <div className="cx-sec-actions">
        {lock.primary === 'unlock' ? (
          <button type="button" className="cx-power-button" onClick={commands.onUnlock}>
            <LockOpen size={18} aria-hidden="true" />
            {t('detail.lock.unlock')}
          </button>
        ) : (
          <button
            type="button"
            className="cx-power-button"
            onClick={commands.onLock}
            disabled={lock.primary === null}
            aria-busy={lock.isBusy || undefined}
          >
            <Lock size={18} aria-hidden="true" />
            {lock.isBusy ? t(lock.stateKey) : t('detail.lock.lock')}
          </button>
        )}
        {lock.secondaryUnlock || lock.supportsOpen ? (
          <div className="cx-button-row">
            {lock.secondaryUnlock ? (
              <button type="button" className="cx-secondary-button" onClick={commands.onUnlock}>
                <LockOpen size={16} aria-hidden="true" />
                {t('detail.lock.unlock')}
              </button>
            ) : null}
            {lock.supportsOpen ? (
              <button type="button" className="cx-secondary-button" onClick={commands.onOpen} disabled={!lock.canOpen}>
                <DoorOpen size={16} aria-hidden="true" />
                {t('detail.lock.openLatch')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {readings.length > 0 ? (
        <DetailSection title={t('detail.security.status')}>
          <ReadingList items={readings} />
        </DetailSection>
      ) : null}

      {activity ? <SecurityActivity activity={activity} /> : null}
    </>
  );
}
