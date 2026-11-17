// One thing that needs attention in the inbox: what it is, where and since
// when, and its Open, Snooze and Ignore actions.
import { useId, useState } from 'react';
import {
  BatteryLow,
  CircleAlert,
  DoorOpen,
  Droplets,
  Hourglass,
  LockOpen,
  ShieldAlert,
  TriangleAlert,
  WifiOff,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  formatHomeAttentionDuration,
  type HomeAttentionCategory,
  type HomeAttentionItem,
  type HomeAttentionSeverity,
} from '../../../components/homeAttention/homeAttentionEngine';
import type { HomeAttentionSnoozePreset } from '../../../components/homeAttention/homeAttentionSuppressions';

const CATEGORY_ICON: Record<HomeAttentionCategory, LucideIcon> = {
  safety: Droplets,
  security: LockOpen,
  opening: DoorOpen,
  availability: WifiOff,
  battery: BatteryLow,
  configuration: Wrench,
  energy: Zap,
  maintenance: Hourglass,
};

const SEVERITY_ICON: Record<HomeAttentionSeverity, LucideIcon> = {
  critical: ShieldAlert,
  warning: TriangleAlert,
  info: CircleAlert,
};

const SNOOZE_PRESETS: HomeAttentionSnoozePreset[] = ['hour', 'evening', 'tomorrow'];

export function AttentionRow({
  item,
  now,
  onOpen,
  onSnooze,
  onIgnore,
  rowRef,
}: {
  item: HomeAttentionItem;
  now: number;
  onOpen: (item: HomeAttentionItem) => void;
  onSnooze: (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => void;
  onIgnore: (item: HomeAttentionItem) => void;
  rowRef: (element: HTMLLIElement | null) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const [isSnoozeOpen, setIsSnoozeOpen] = useState(false);
  const Icon = CATEGORY_ICON[item.category] ?? SEVERITY_ICON[item.severity];
  const duration = formatHomeAttentionDuration(item.activeSince, now);
  const context = item.areaName || item.deviceName || item.entityId;
  const canSuppress = item.severity !== 'critical';
  // The app opens the entity's card, or the device's page when there is no card.
  const canOpen = Boolean(item.entityId || item.deviceId || item.route);
  const snoozeLabels: Record<HomeAttentionSnoozePreset, string> = {
    hour: t('attention.snooze.hour'),
    evening: t('attention.snooze.evening'),
    tomorrow: t('attention.snooze.tomorrow'),
  };

  return (
    <li ref={rowRef} className="cx-inbox-item" data-severity={item.severity}>
      <span className="cx-inbox-item__icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2} />
      </span>
      <div className="cx-inbox-item__body">
        <p id={titleId} className="cx-inbox-item__title">{item.title}</p>
        <p className="cx-inbox-item__meta">
          {[item.description, context, duration].filter(Boolean).join(' · ')}
        </p>
        <div className="cx-inbox-item__actions">
          {canOpen ? (
            <button type="button" className="cx-inbox-action" aria-describedby={titleId} onClick={() => onOpen(item)}>
              {t('compact.activity.open')}
            </button>
          ) : null}
          {canSuppress ? (
            <>
              <button
                type="button"
                className="cx-inbox-action"
                aria-expanded={isSnoozeOpen}
                aria-describedby={titleId}
                onClick={() => setIsSnoozeOpen((value) => !value)}
              >
                {t('compact.activity.snooze')}
              </button>
              <button type="button" className="cx-inbox-action" aria-describedby={titleId} onClick={() => onIgnore(item)}>
                {t('compact.activity.ignore')}
              </button>
            </>
          ) : (
            <span className="cx-inbox-item__pinned">{t('attention.alwaysVisible')}</span>
          )}
        </div>
        {isSnoozeOpen ? (
          <div className="cx-inbox-item__actions" role="group" aria-label={t('attention.snooze.aria', { title: item.title })}>
            {SNOOZE_PRESETS.map((preset) => (
              <button key={preset} type="button" className="cx-inbox-action" onClick={() => onSnooze(item, preset)}>
                {snoozeLabels[preset]}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </li>
  );
}
