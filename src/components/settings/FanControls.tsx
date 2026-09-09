import React from 'react';
import { Fan, Power, RotateCcw, RotateCw, Waves } from 'lucide-react';
import { CONTEXT_PANEL_LAYOUT } from './layoutClasses';
import GlassSegmentSelect from '../ui/GlassSegmentSelect';
import GlassSlider from '../ui/GlassSlider';
import { ContextPanelHeader } from './ContextPanelHeader';
import { CommandFeedbackNotice } from '../widgets/CommandFeedbackBadge';
import { buildFanCardModel } from '../widgets/fanCardModel';
import type { MockEntityState } from '../../types/ha';
import type { Widget } from '../../types/dashboardModels';
import type { FanDirection } from '../../utils/fanUtils';
import { useI18n } from '../../i18n/I18nProvider';
import '../widgets/FanCard.css';

export type FanControlsDescriptor = {
  name: string;
  entityId?: string;
  state: string;
  entity?: MockEntityState;
};

type FanControlsProps = {
  fan: FanControlsDescriptor;
  onToggle: () => void;
  onSetSpeed?: (speed: number) => void;
  onSetPresetMode?: (presetMode: string) => void;
  onSetDirection?: (direction: FanDirection) => void;
  onToggleOscillation?: (next: boolean) => void;
};

/**
 * The expanded fan panel.
 *
 * Every block below is gated on a feature the entity declared. A fan with only
 * TURN_ON and TURN_OFF renders the header and the power block and nothing else;
 * the bedroom ceiling fan, which declares 61, renders everything except
 * oscillation, because OSCILLATE is the one bit it does not have.
 *
 * Nothing here holds a draft value. Every control reads the measured attribute,
 * so a speed the fan has not confirmed is never shown as selected.
 */
export function FanControls({
  fan,
  onToggle,
  onSetSpeed,
  onSetPresetMode,
  onSetDirection,
  onToggleOscillation,
}: FanControlsProps) {
  const { locale, t } = useI18n();

  // The panel reuses the card's model so the two surfaces cannot disagree about
  // what the fan supports or what speed it is running at.
  const widget = {
    id: fan.entityId ?? 'fan',
    kind: 'fan',
    title: fan.name,
    entityId: fan.entityId ?? '',
    status: fan.state,
    isOn: fan.state === 'on',
    layout: { i: fan.entityId ?? 'fan', x: 0, y: 0, w: 2, h: 3 },
  } satisfies Widget;
  const model = buildFanCardModel({ widget, liveEntity: fan.entity, locale });

  const canCommand = model.isAvailable && !model.pending;
  const canToggle = canCommand && model.supportsToggle;
  const canSetSpeed = canCommand && model.supportsSetSpeed && model.speedCount !== undefined && Boolean(onSetSpeed);
  const canSetPreset = canCommand && model.supportsPresetMode && model.presetModes.length > 0 && Boolean(onSetPresetMode);
  const canSetDirection = canCommand && model.supportsDirection && Boolean(onSetDirection);
  const canOscillate = canCommand && model.supportsOscillate && Boolean(onToggleOscillation);

  // One button per detent, but only while the fan is a stepped device. A
  // hundred-step percentage fan gets a slider instead of a hundred buttons.
  const speedOptions =
    model.usesSpeedDetents && model.speedCount !== undefined
      ? Array.from({ length: model.speedCount + 1 }, (_, index) => ({
          value: index,
          label: index === 0 ? t('controls.fan.speedOff') : String(index),
          ariaLabel:
            index === 0
              ? t('controls.fan.setSpeedOff')
              : t('controls.fan.setSpeed', { speed: index, count: model.speedCount as number }),
        }))
      : [];

  return (
    <div className={CONTEXT_PANEL_LAYOUT.shell}>
      <ContextPanelHeader
        title={fan.name}
        subtitle={model.caption}
        icon={<Fan size={21} />}
        fallbackTitle={t('controls.fan.title')}
      />

      <CommandFeedbackNotice entry={model.commandFeedback} />

      {model.supportsToggle ? (
        <div className={CONTEXT_PANEL_LAYOUT.section}>
          <div className="mb-3 flex items-center justify-between gap-3 px-1">
            <span className="text-sm font-medium text-[color:var(--ui-text-secondary)]">{t('controls.common.status')}</span>
            <span className="text-xs font-semibold text-[color:var(--ui-text-tertiary)]">{model.stateLabel}</span>
          </div>
          <button
            type="button"
            onClick={onToggle}
            disabled={!canToggle}
            className={`group flex min-h-[5rem] w-full items-center justify-between gap-4 rounded-[1.55rem] border px-4 text-left transition-all active:scale-[0.985] disabled:cursor-not-allowed ${
              model.isOn
                ? 'liquid-glass-selection border-[color:rgb(var(--ui-accent-rgb)/0.34)] shadow-[0_14px_35px_var(--ui-shadow-soft)]'
                : 'dashboard-content-surface-soft border-[color:var(--ui-border)]'
            } ${canToggle ? 'hover:border-[color:var(--ui-border-strong)]' : 'opacity-55'}`}
            aria-label={t(model.isOn ? 'controls.fan.turnOff' : 'controls.fan.turnOn', { name: fan.name })}
          >
            <span className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  model.isOn
                    ? 'border-[color:rgb(var(--ui-accent-rgb)/0.58)] bg-[color:var(--ui-accent)] text-[color:var(--ui-accent-contrast)]'
                    : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
                }`}
              >
                <Fan size={19} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-base font-semibold text-[color:var(--ui-text-primary)]">
                  {model.stateLabel}
                </span>
                <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-tertiary)]">
                  {model.supportsSetSpeed ? model.speedLabel : t('controls.fan.title')}
                </span>
              </span>
            </span>
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
                model.isOn
                  ? 'border-[color:rgb(var(--ui-accent-rgb)/0.58)] bg-[color:var(--ui-accent)] text-[color:var(--ui-accent-contrast)]'
                  : 'border-[color:var(--ui-border)] bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]'
              }`}
            >
              <Power size={17} />
            </span>
          </button>
        </div>
      ) : null}

      {model.supportsSetSpeed ? (
        <div className={CONTEXT_PANEL_LAYOUT.section}>
          <div className="mb-3 flex items-center justify-between gap-3 px-1">
            <span className="text-sm font-medium text-[color:var(--ui-text-secondary)]">{t('controls.fan.speed')}</span>
            <span className="text-xs font-semibold text-[color:var(--ui-text-tertiary)]">{model.speedLabel}</span>
          </div>
          {model.usesSpeedDetents && model.speedCount !== undefined ? (
            <GlassSegmentSelect<number>
              ariaLabel={t('controls.fan.speed')}
              scrollable={model.speedCount > 5}
              minOptionWidth="2.6rem"
              disabled={!canSetSpeed}
              options={speedOptions}
              // Undefined when the fan reported no percentage, so no detent is
              // drawn as active rather than one being guessed.
              value={model.hasMeasuredSpeed ? model.speed : undefined}
              onChange={(speed) => onSetSpeed?.(speed)}
            />
          ) : model.speedCount !== undefined ? (
            <GlassSlider
              tone="cyan"
              min={0}
              max={model.speedCount}
              step={1}
              value={model.speed ?? 0}
              disabled={!canSetSpeed || !model.hasMeasuredSpeed}
              aria-label={t('controls.fan.speed')}
              aria-valuetext={model.speedLabel}
              onChange={(event) => onSetSpeed?.(Number(event.currentTarget.value))}
            />
          ) : (
            <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('card.fan.speedStepUnknown')}</p>
          )}
          {model.speedCount !== undefined && !model.hasMeasuredSpeed ? (
            <p className="mt-2 px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('card.fan.speedUnknown')}</p>
          ) : null}
        </div>
      ) : null}

      {model.supportsPresetMode && model.presetModes.length > 0 ? (
        <div className={CONTEXT_PANEL_LAYOUT.section}>
          <div className="mb-3 flex items-center justify-between gap-3 px-1">
            <span className="text-sm font-medium text-[color:var(--ui-text-secondary)]">{t('controls.fan.preset')}</span>
          </div>
          <GlassSegmentSelect<string>
            ariaLabel={t('controls.fan.preset')}
            scrollable={model.presetModes.length > 3}
            minOptionWidth="4rem"
            disabled={!canSetPreset}
            options={model.presetModes.map((mode) => ({
              value: mode,
              // Preset names come from Home Assistant and are shown verbatim.
              label: mode,
              ariaLabel: t('controls.fan.setPreset', { mode }),
            }))}
            value={model.presetMode}
            onChange={(mode) => onSetPresetMode?.(mode)}
          />
        </div>
      ) : null}

      {model.supportsDirection ? (
        <div className={CONTEXT_PANEL_LAYOUT.section}>
          <div className="mb-3 flex items-center justify-between gap-3 px-1">
            <span className="text-sm font-medium text-[color:var(--ui-text-secondary)]">{t('controls.fan.direction')}</span>
          </div>
          <GlassSegmentSelect<FanDirection>
            ariaLabel={t('controls.fan.direction')}
            minOptionWidth="5rem"
            disabled={!canSetDirection}
            options={[
              {
                value: 'forward',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <RotateCw size={14} />
                    {t('controls.fan.direction.forward')}
                  </span>
                ),
                ariaLabel: t('controls.fan.direction.forward'),
              },
              {
                value: 'reverse',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <RotateCcw size={14} />
                    {t('controls.fan.direction.reverse')}
                  </span>
                ),
                ariaLabel: t('controls.fan.direction.reverse'),
              },
            ]}
            value={model.direction}
            onChange={(direction) => onSetDirection?.(direction)}
          />
        </div>
      ) : null}

      {model.supportsOscillate ? (
        <div className={CONTEXT_PANEL_LAYOUT.section}>
          <button
            type="button"
            onClick={() => onToggleOscillation?.(!(model.oscillating ?? false))}
            disabled={!canOscillate}
            aria-pressed={model.oscillating ?? false}
            className={`flex w-full items-center justify-between gap-3 rounded-[1.55rem] border px-4 py-4 text-left transition-all active:scale-[0.985] disabled:cursor-not-allowed ${
              model.oscillating
                ? 'liquid-glass-selection border-[color:rgb(var(--ui-accent-rgb)/0.34)]'
                : 'dashboard-content-surface-soft border-[color:var(--ui-border)]'
            } ${canOscillate ? '' : 'opacity-55'}`}
          >
            <span className="inline-flex min-w-0 items-center gap-3">
              <Waves size={18} className="shrink-0 text-[color:var(--ui-text-secondary)]" />
              <span className="truncate text-sm font-semibold text-[color:var(--ui-text-primary)]">
                {t('controls.fan.oscillation')}
              </span>
            </span>
            <span className="shrink-0 text-xs font-semibold text-[color:var(--ui-text-tertiary)]">
              {model.oscillating === undefined
                ? t('controls.fan.oscillationUnknown')
                : t(model.oscillating ? 'controls.fan.oscillationOn' : 'controls.fan.oscillationOff')}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
