import React, { useEffect, useRef, useState } from 'react';
import { Fan, Power } from 'lucide-react';
import GlassSlider from '../ui/GlassSlider';
import GlassSegmentSelect from '../ui/GlassSegmentSelect';
import type { FanCardModel } from './fanCardModel';
import type { WidgetDisplayVariant } from './widgetDisplayVariant';
import { CommandFeedbackBadge } from './CommandFeedbackBadge';
import { useI18n } from '../../i18n/I18nProvider';
import './FanCard.css';

type FanCardViewProps = {
  model: FanCardModel;
  layoutVariant: WidgetDisplayVariant;
  isSelected: boolean;
  isEditMode: boolean;
  /** True when Home Assistant is unreachable, so no command can be sent. */
  isConnectionDown?: boolean;
  rootRef?: React.Ref<HTMLDivElement>;
  onOpen: () => void;
  onToggle?: () => void;
  onSpeedChange?: (speed: number) => void;
  onPresetModeChange?: (presetMode: string) => void;
};

/**
 * How long one blade revolution takes, per detent.
 *
 * Cosmetic, and deliberately derived from the measured speed rather than the
 * requested one: if the fan never reported a percentage the blades do not turn
 * at all, because there is no speed to draw.
 */
function resolveSpinDuration(model: FanCardModel) {
  if (!model.isOn || !model.hasMeasuredSpeed) return undefined;
  const fraction =
    model.speed !== undefined && model.speedCount
      ? model.speed / model.speedCount
      : (model.percentage ?? 0) / 100;
  if (fraction <= 0) return undefined;
  // 1.8s at the slowest detent down to 0.4s at full, so the difference between
  // speeds is legible without the icon becoming a blur.
  return `${(1.8 - fraction * 1.4).toFixed(2)}s`;
}

export function FanCardView({
  model,
  layoutVariant,
  isSelected,
  isEditMode,
  isConnectionDown = false,
  rootRef,
  onOpen,
  onToggle,
  onSpeedChange,
  onPresetModeChange,
}: FanCardViewProps) {
  const { t } = useI18n();
  const [draftSpeed, setDraftSpeed] = useState<number | null>(null);
  const pointerActiveRef = useRef(false);

  const controlsReachable = model.isAvailable && !isConnectionDown && !isEditMode;
  // A pending command blocks a second tap, so the user cannot queue the
  // opposite of a command that has not answered yet.
  const acceptsNewCommand = controlsReachable && !model.pending;
  const canToggle = acceptsNewCommand && model.supportsToggle && Boolean(onToggle);
  // Speed only appears with SET_SPEED, and only once the entity has told us how
  // many detents it has. A fan reporting no percentage_step gets no slider,
  // because a continuous 0-100 range would land between its real speeds.
  const canUseSpeed =
    controlsReachable &&
    model.supportsSetSpeed &&
    model.speedCount !== undefined &&
    Boolean(onSpeedChange);
  // Preset modes only appear with PRESET_MODE, and only list what the entity
  // declared. The names are Home Assistant's own and are never translated.
  const canUsePresets =
    acceptsNewCommand && model.supportsPresetMode && model.presetModes.length > 0 && Boolean(onPresetModeChange);
  const showControls = layoutVariant === 'standard' || layoutVariant === 'full';

  useEffect(() => {
    if (!pointerActiveRef.current) setDraftSpeed(null);
  }, [model.speed, model.percentage]);

  // The slider shows the measured detent. While the user is dragging it shows
  // their finger, and the moment the pointer is released it goes back to
  // reporting whatever the fan has actually confirmed.
  const sliderValue = draftSpeed ?? model.speed ?? 0;

  const commitSpeed = (rawValue: number) => {
    const count = model.speedCount ?? 0;
    const next = Math.max(0, Math.min(count, Math.round(rawValue)));
    setDraftSpeed(next);
    onSpeedChange?.(next);
  };

  const spinDuration = resolveSpinDuration(model);
  const style = spinDuration
    ? ({ '--fan-card-spin-duration': spinDuration } as React.CSSProperties)
    : undefined;

  const renderSpeed = () => {
    if (!model.supportsSetSpeed) return null;
    // The entity declared SET_SPEED but never said how large a step is, so
    // there is no honest control to draw: any slider would guess at detents.
    if (model.speedCount === undefined) {
      return <span className="fan-card__note">{t('card.fan.speedStepUnknown')}</span>;
    }

    // One button per detent, off included. `value` is undefined when the fan
    // reported no percentage, so nothing is drawn as selected rather than zero
    // being shown as if it had been measured. Up to eight speeds every detent
    // stays on screen: a row that has to be scrolled hid the fastest setting on
    // a card this narrow. The off detent is an icon so no language widens it.
    if (model.usesSpeedDetents) {
      return (
        <GlassSegmentSelect<number>
          className="fan-card__speed-detents"
          ariaLabel={t('controls.fan.speedAria', { name: model.title })}
          scrollable={model.speedCount > 8}
          minOptionWidth="2.1rem"
          disabled={!canUseSpeed}
          options={Array.from({ length: model.speedCount + 1 }, (_, index) => ({
            value: index,
            // shrink-0: a detent this narrow leaves almost no content box, and a
            // shrinking icon collapses to a line while text simply overflows.
            label: index === 0 ? <Power size={14} className="shrink-0" aria-hidden="true" /> : String(index),
            title: index === 0 ? t('controls.fan.speedOff') : undefined,
            ariaLabel:
              index === 0
                ? t('controls.fan.setSpeedOff')
                : t('controls.fan.setSpeed', { speed: index, count: model.speedCount as number }),
          }))}
          value={model.hasMeasuredSpeed ? model.speed : undefined}
          onChange={(speed) => onSpeedChange?.(speed)}
          optionClassName="h-8 px-1"
        />
      );
    }

    // A percentage fan. Without a measured percentage the slider would have to
    // sit somewhere, and every position it could take is a claim about a value
    // nobody read, so the card says what it knows instead.
    if (!model.hasMeasuredSpeed) {
      return <span className="fan-card__note">{t('card.fan.speedUnknown')}</span>;
    }

    return (
      <div className="fan-card__speed">
        <span className="fan-card__speed-value">{`${model.speed ?? 0}/${model.speedCount}`}</span>
        <GlassSlider
          className="fan-card__speed-range"
          tone="cyan"
          variant="compact"
          min={0}
          max={model.speedCount}
          step={1}
          value={sliderValue}
          disabled={!canUseSpeed}
          aria-label={t('controls.fan.speedAria', { name: model.title })}
          aria-valuetext={model.speedLabel}
          onPointerDown={(event) => {
            event.stopPropagation();
            pointerActiveRef.current = true;
            setDraftSpeed(Number(event.currentTarget.value));
          }}
          onPointerUp={(event) => {
            event.stopPropagation();
            pointerActiveRef.current = false;
            commitSpeed(Number(event.currentTarget.value));
          }}
          onPointerCancel={(event) => {
            event.stopPropagation();
            pointerActiveRef.current = false;
            setDraftSpeed(null);
          }}
          onChange={(event) => setDraftSpeed(Number(event.currentTarget.value))}
          onClick={(event) => event.stopPropagation()}
          onKeyUp={(event) => {
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
              commitSpeed(Number(event.currentTarget.value));
            }
          }}
        />
      </div>
    );
  };

  const renderPresets = () => {
    if (!model.supportsPresetMode || model.presetModes.length === 0) return null;
    return (
      <GlassSegmentSelect
        className="fan-card__modes"
        ariaLabel={t('controls.fan.presetAria', { name: model.title })}
        scrollable={model.presetModes.length > 3}
        disabled={!canUsePresets}
        minOptionWidth="3.2rem"
        options={model.presetModes.map((mode) => ({
          value: mode,
          // Home Assistant's own preset name, shown exactly as the entity spelled it.
          label: mode,
          ariaLabel: t('controls.fan.setPreset', { mode }),
        }))}
        value={model.presetMode}
        onChange={(mode) => onPresetModeChange?.(mode)}
      />
    );
  };

  return (
    <div
      ref={rootRef}
      className={`fan-card ${isSelected ? 'selection-corners' : ''}`}
      data-fan-state={model.state}
      data-fan-tone={model.tone}
      data-fan-variant={layoutVariant}
      data-fan-speed-support={model.supportsSetSpeed ? 'true' : 'false'}
      data-fan-oscillate-support={model.supportsOscillate ? 'true' : 'false'}
      data-fan-pending={model.pending ? 'true' : 'false'}
      data-command-state={model.commandFeedback?.state ?? 'idle'}
      data-connection-down={isConnectionDown ? 'true' : 'false'}
      style={style}
      aria-label={`${model.title}, ${model.compactStateLabel}`}
      aria-busy={model.pending || undefined}
    >
      <div
        className="liquid-glass-card fan-card__surface"
        onClick={(event) => {
          if (isEditMode) return;
          event.stopPropagation();
          onOpen();
        }}
      >
        <span
          className={`fan-card__icon-shell ${model.pending ? 'fan-card__icon-shell--pending' : ''}`}
          aria-hidden="true"
        >
          <Fan className={`fan-card__icon ${spinDuration ? 'fan-card__icon--spinning' : ''}`} />
        </span>

        <span className="fan-card__meta">
          <span className="fan-card__title" title={model.title}>{model.title}</span>
          <span className="fan-card__status" title={model.caption}>{model.compactStateLabel}</span>
          {isConnectionDown ? (
            <span className="fan-card__status fan-card__status--offline">
              {t('command.feedback.offline.short')}
            </span>
          ) : (
            <CommandFeedbackBadge entry={model.commandFeedback} className="fan-card__feedback" />
          )}
        </span>

        {model.supportsToggle ? (
          <button
            type="button"
            className="fan-card__toggle"
            disabled={!canToggle}
            aria-pressed={model.isOn}
            aria-label={t(model.isOn ? 'controls.fan.turnOff' : 'controls.fan.turnOn', { name: model.title })}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onToggle?.();
            }}
          >
            <Power aria-hidden="true" />
          </button>
        ) : null}

        {showControls ? (
          <div className="fan-card__controls" onClick={(event) => event.stopPropagation()}>
            {renderSpeed()}
            {layoutVariant === 'full' ? renderPresets() : null}
          </div>
        ) : null}
      </div>

      {isEditMode ? (
        <div
          role="button"
          tabIndex={0}
          className="fan-card__edit-handle widget-card-handle cursor-grab"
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
