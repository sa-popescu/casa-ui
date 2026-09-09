import React from 'react';
import {
  Droplets,
  Fan,
  Flame,
  Lightbulb,
  Monitor,
  Plug,
  Power,
  Router,
  Sprout,
  ToggleRight,
  Tv,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import type { SwitchCardModel, SwitchDeviceIcon } from './switchCardModel';
import { CommandFeedbackBadge } from './CommandFeedbackBadge';
import { useI18n } from '../../i18n/I18nProvider';
import './SwitchCard.css';

type SwitchCardViewProps = {
  model: SwitchCardModel;
  isSelected: boolean;
  isEditMode: boolean;
  onToggle: () => void;
  onOpen: () => void;
  /** True when Home Assistant is unreachable, so no command can be sent. */
  isConnectionDown?: boolean;
  rootRef?: React.Ref<HTMLDivElement>;
};

const SWITCH_ICON_MAP: Record<SwitchDeviceIcon, LucideIcon> = {
  power: Power,
  plug: Plug,
  toggle: ToggleRight,
  fan: Fan,
  light: Lightbulb,
  irrigation: Sprout,
  water: Droplets,
  heater: Flame,
  tv: Tv,
  monitor: Monitor,
  router: Router,
  pool: Waves,
};

export function SwitchCardView({
  model,
  isSelected,
  isEditMode,
  onToggle,
  onOpen,
  isConnectionDown = false,
  rootRef,
}: SwitchCardViewProps) {
  const { t } = useI18n();
  const DeviceIcon = SWITCH_ICON_MAP[model.deviceIcon];
  // A pending command blocks a second tap so the user cannot queue the opposite
  // command behind one that has not answered yet. An unreachable Home Assistant
  // blocks the tap before it happens rather than swallowing it.
  const canToggle = !isEditMode && model.available && !model.pending && !isConnectionDown;
  const unavailableReason = isConnectionDown
    ? t('command.feedback.offline')
    : model.pending
      ? t('command.feedback.busy')
      : undefined;

  const handleSurfaceKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!canToggle || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    onToggle();
  };

  return (
    <div
      ref={rootRef}
      className="switch-card"
      data-switch-state={model.available ? (model.isOn ? 'on' : 'off') : 'unavailable'}
      data-switch-pending={model.pending ? 'true' : 'false'}
      data-command-state={model.commandFeedback?.state ?? 'idle'}
      data-connection-down={isConnectionDown ? 'true' : 'false'}
      data-switch-has-consumption={model.consumption.available ? 'true' : 'false'}
    >
      <div
        className={`liquid-glass-card switch-card__surface ${isSelected ? 'selection-corners' : ''}`}
        role={!isEditMode ? 'switch' : undefined}
        tabIndex={canToggle ? 0 : undefined}
        aria-checked={!isEditMode ? model.isOn : undefined}
        aria-disabled={!isEditMode && !canToggle ? true : undefined}
        aria-busy={model.pending || undefined}
        title={unavailableReason}
        onClick={canToggle ? onToggle : undefined}
        onKeyDown={handleSurfaceKeyDown}
      >
        <span className={`switch-card__icon-shell ${model.pending ? 'switch-card__icon-shell--pending' : ''}`} aria-hidden="true">
          <DeviceIcon className="switch-card__icon" />
        </span>

        <span className="switch-card__meta">
          <span className="switch-card__title" title={model.title}>{model.title}</span>
          <span className="switch-card__status switch-card__status--base">{model.statusLabel}</span>
          <span className="switch-card__status switch-card__status--compact">{model.compactStatusLabel}</span>
          {isConnectionDown ? (
            <span className="switch-card__status switch-card__status--offline">
              {t('command.feedback.offline.short')}
            </span>
          ) : (
            <CommandFeedbackBadge entry={model.commandFeedback} className="switch-card__feedback" />
          )}
        </span>

        <span className="switch-card__state-indicator" aria-hidden="true">
          <span className="switch-card__state-dot" />
        </span>

        <span className="switch-card__consumption" aria-label={`${model.consumption.label}: ${model.consumption.combinedText}`}>
          <small>{model.consumption.label}</small>
          <span className="switch-card__consumption-value">
            <strong>{model.consumption.valueText}</strong>
            {model.consumption.unit ? <span>{model.consumption.unit}</span> : null}
          </span>
          {model.consumption.helperText ? (
            <span className="switch-card__consumption-helper">{model.consumption.helperText}</span>
          ) : null}
        </span>
      </div>

      {isEditMode ? (
        <div
          role="button"
          tabIndex={0}
          className="switch-card__edit-handle widget-card-handle cursor-grab"
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              event.stopPropagation();
              onOpen();
            }
          }}
          aria-label={t('card.configure', { name: model.title })}
        />
      ) : null}
    </div>
  );
}
