import React from 'react';
import { ChevronDown, Clock3, Plus, X } from 'lucide-react';
import { IconGlyph } from './IconGlyph';
import { SegmentedControl } from '../../components/compact';
import { useI18n } from '../../i18n/I18nProvider';
import { ScheduleConditionFields, TemperatureField, ThresholdField } from './builder/BuilderFields';
import { isThreshold } from './options/numericOptions';
import { isScheduleCondition } from './options/scheduleConditions';

function NarrativePill({ value, placeholder, onClick }) {
  return (
    <button type="button" onClick={onClick} className="cx-builder-pill" data-empty={value ? undefined : ''}>
      {value ? <IconGlyph name={value.icon} size={18} className="cx-builder-pill__icon" /> : null}
      <span className="cx-builder-pill__label">{value ? value.label : placeholder}</span>
      <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="cx-builder-pill__chevron" />
    </button>
  );
}

function SequenceTimerPill({ label, value, onChange, onClear }) {
  const { t } = useI18n();
  const inputId = React.useId();

  return (
    <div className="cx-builder-timer">
      <Clock3 size={16} strokeWidth={2} aria-hidden="true" />
      <label htmlFor={inputId} className="cx-builder-timer__label">{label}</label>
      <input
        id={inputId}
        type="number"
        min={1}
        step={1}
        value={value}
        onChange={(eventInput) =>
          onChange(Math.max(0, Number.parseInt(eventInput.target.value || '0', 10) || 0))
        }
        className="cx-builder-timer__input"
      />
      <span className="cx-builder-timer__unit" aria-hidden="true">s</span>
      <button
        type="button"
        onClick={onClear}
        className="cx-builder-icon-button"
        aria-label={t('automations.builder.removeTimer')}
      >
        <X size={16} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

function AddLink({ onClick, children }) {
  return (
    <button type="button" onClick={onClick} className="cx-builder-add">
      <Plus size={16} strokeWidth={2} aria-hidden="true" />
      {children}
    </button>
  );
}

/**
 * The sentence an automation is built from: when, only if, then. It sits in a
 * sheet over the list; what it writes to Home Assistant is decided by the page.
 */
export function BuilderPanel({
  automationName,
  onAutomationNameChange,
  event,
  eventTime,
  onEventTimeChange,
  conditions,
  conditionLogic,
  onConditionLogicChange,
  onOpenConditionMenuAt,
  onAddCondition,
  onRemoveCondition,
  onConditionChange,
  onClearConditions,
  onEventChange,
  actions,
  onActionChange,
  onOpenActionMenuAt,
  onAddAction,
  onRemoveAction,
  showCondition,
  onOpenEventMenu,
  onShowCondition,
  eventPersistenceSeconds,
  onEventPersistenceSecondsChange,
  conditionPersistenceSeconds,
  onConditionPersistenceSecondsChange,
  narrativePreview,
  canSave,
  onSave,
  onReset,
  editingId,
  onCancelEdit,
  connected,
  isSaving,
  saveError,
  writeBlockedReason,
}) {
  const { t } = useI18n();
  const nameId = React.useId();
  const timeId = React.useId();
  const safeConditions = Array.isArray(conditions) ? conditions : [];
  // "Valid for" is how long an entity has been in its state, so it needs a
  // condition on an entity.
  const hasStateCondition = safeConditions.some(
    (item) => !isScheduleCondition(item) && !isThreshold(item),
  );
  const eventSupportsPersistence =
    event?.triggerType === 'state' ||
    event?.triggerType === 'numeric' ||
    event?.triggerConfig?.trigger === 'state';
  const safeActions = Array.isArray(actions) ? actions : [];
  const setDelayAt = (index, seconds) =>
    onActionChange(index, { ...safeActions[index], delaySeconds: seconds });

  return (
    <div className="cx-builder">
      {writeBlockedReason ? (
        <p className="cx-builder-notice" data-tone="warning">{writeBlockedReason}</p>
      ) : null}

      <div className="cx-builder-field">
        <label htmlFor={nameId} className="cx-builder-label">
          {t('automations.builder.nameLabel')}
        </label>
        <input
          id={nameId}
          value={automationName}
          onChange={(eventInput) => onAutomationNameChange(eventInput.target.value)}
          placeholder={t('automations.builder.namePlaceholder')}
          className="cx-builder-input"
        />
      </div>

      <section className="cx-builder-step">
        <h3 className="cx-builder-step__title">{t('automations.builder.when')}</h3>
        <NarrativePill
          value={event}
          placeholder={t('automations.builder.eventPlaceholder')}
          onClick={onOpenEventMenu}
        />
        {event?.triggerType === 'time' ? (
          <div className="cx-builder-field">
            <label htmlFor={timeId} className="cx-builder-label">{t('automations.builder.timeLabel')}</label>
            <input
              id={timeId}
              type="time"
              value={eventTime}
              onChange={(eventInput) => onEventTimeChange(eventInput.target.value)}
              className="cx-builder-input"
            />
          </div>
        ) : null}
        {event && isThreshold(event) ? (
          <ThresholdField option={event} kind="trigger" onChange={onEventChange} />
        ) : null}
        {event?.triggerType === 'manual_event' ? (
          <p className="cx-builder-hint">{t('automations.builder.manualTriggerNote')}</p>
        ) : null}
        {eventSupportsPersistence && eventPersistenceSeconds > 0 ? (
          <SequenceTimerPill
            label={t('automations.builder.timerForAtLeast')}
            value={eventPersistenceSeconds}
            onChange={onEventPersistenceSecondsChange}
            onClear={() => onEventPersistenceSecondsChange(0)}
          />
        ) : null}
        {eventSupportsPersistence && eventPersistenceSeconds === 0 ? (
          <AddLink onClick={() => onEventPersistenceSecondsChange(30)}>
            {t('automations.builder.addForAtLeast')}
          </AddLink>
        ) : null}
      </section>

      <section className="cx-builder-step">
        {!showCondition ? (
          <AddLink onClick={onShowCondition}>{t('automations.builder.addOnlyIf')}</AddLink>
        ) : (
          <>
            <div className="cx-builder-step__head">
              <h3 className="cx-builder-step__title">{t('automations.builder.onlyIf')}</h3>
              <button type="button" onClick={onClearConditions} className="cx-builder-text-button">
                {t('automations.builder.removeBlock')}
              </button>
            </div>
            <SegmentedControl
              label={t('automations.builder.conditionLogicLabel')}
              options={[
                { value: 'and', label: t('automations.logic.and') },
                { value: 'or', label: t('automations.logic.or') },
              ]}
              value={conditionLogic}
              onChange={onConditionLogicChange}
            />
            {safeConditions.map((conditionItem, index) => (
              <div key={`${conditionItem.id}-${index}`} className="cx-builder-condition">
                {index > 0 ? (
                  <span className="cx-builder-condition__joint">
                    {conditionLogic === 'and'
                      ? t('automations.builder.andAlsoIf')
                      : t('automations.builder.orIf')}
                  </span>
                ) : null}
                <div className="cx-builder-condition__row">
                  <NarrativePill
                    value={conditionItem}
                    placeholder={t('automations.builder.conditionPlaceholder')}
                    onClick={() => onOpenConditionMenuAt(index)}
                  />
                  <button
                    type="button"
                    onClick={() => onRemoveCondition(index)}
                    className="cx-builder-icon-button"
                    aria-label={t('automations.builder.removeCondition')}
                  >
                    <X size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
                {isScheduleCondition(conditionItem) ? (
                  <ScheduleConditionFields
                    condition={conditionItem}
                    onChange={(next) => onConditionChange(index, next)}
                  />
                ) : null}
                {isThreshold(conditionItem) ? (
                  <ThresholdField
                    option={conditionItem}
                    kind="condition"
                    onChange={(next) => onConditionChange(index, next)}
                  />
                ) : null}
              </div>
            ))}
            {hasStateCondition && conditionPersistenceSeconds > 0 ? (
              <SequenceTimerPill
                label={t('automations.builder.timerValidFor')}
                value={conditionPersistenceSeconds}
                onChange={onConditionPersistenceSecondsChange}
                onClear={() => onConditionPersistenceSecondsChange(0)}
              />
            ) : null}
            <AddLink onClick={onAddCondition}>{t('automations.builder.addOnlyIf')}</AddLink>
            {hasStateCondition && conditionPersistenceSeconds === 0 ? (
              <AddLink onClick={() => onConditionPersistenceSecondsChange(30)}>
                {t('automations.builder.addValidFor')}
              </AddLink>
            ) : null}
          </>
        )}
      </section>

      <section className="cx-builder-step">
        <h3 className="cx-builder-step__title">{t('automations.builder.then')}</h3>
        {safeActions.length === 0 ? (
          <NarrativePill
            value={null}
            placeholder={t('automations.builder.actionPlaceholder')}
            onClick={onAddAction}
          />
        ) : null}
        {safeActions.map((actionItem, index) => {
          const delay = Math.max(0, Number(actionItem.delaySeconds ?? 0) || 0);
          return (
            <div key={`${actionItem.id}-${index}`} className="cx-builder-condition">
              {index > 0 ? (
                <span className="cx-builder-condition__joint">{t('automations.builder.thenAlso')}</span>
              ) : null}
              {delay > 0 ? (
                <SequenceTimerPill
                  label={t('automations.builder.timerAfter')}
                  value={delay}
                  onChange={(seconds) => setDelayAt(index, seconds)}
                  onClear={() => setDelayAt(index, 0)}
                />
              ) : (
                <AddLink onClick={() => setDelayAt(index, 10)}>{t('automations.builder.addAfter')}</AddLink>
              )}
              <div className="cx-builder-condition__row">
                <NarrativePill
                  value={actionItem}
                  placeholder={t('automations.builder.actionPlaceholder')}
                  onClick={() => onOpenActionMenuAt(index)}
                />
                {safeActions.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => onRemoveAction(index)}
                    className="cx-builder-icon-button"
                    aria-label={t('automations.builder.removeAction')}
                  >
                    <X size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              {actionItem.valueKind === 'temperature' ? (
                <TemperatureField action={actionItem} onChange={(next) => onActionChange(index, next)} />
              ) : null}
            </div>
          );
        })}
        {safeActions.length > 0 ? (
          <AddLink onClick={onAddAction}>{t('automations.builder.addAction')}</AddLink>
        ) : null}
      </section>

      <div className="cx-builder-preview">
        <p className="cx-builder-label">{t('automations.builder.sentenceTitle')}</p>
        <p className="cx-builder-preview__sentence">{narrativePreview}</p>
        {!connected ? <p className="cx-builder-hint">{t('automations.builder.saveHintDisconnected')}</p> : null}
      </div>

      {saveError ? (
        <p className="cx-builder-notice" data-tone="danger" role="alert">{saveError}</p>
      ) : null}

      <div className="cx-builder-footer">
        <button
          type="button"
          disabled={!canSave}
          onClick={onSave}
          className="cx-automations-action"
          data-tone="primary"
        >
          {isSaving
            ? t('automations.builder.saving')
            : editingId
              ? t('automations.builder.update')
              : t('automations.builder.save')}
        </button>
        {editingId ? (
          <button type="button" onClick={onCancelEdit} className="cx-automations-action">
            {t('automations.builder.cancelEdit')}
          </button>
        ) : (
          <button type="button" disabled={isSaving} onClick={onReset} className="cx-automations-action">
            {t('automations.builder.reset')}
          </button>
        )}
      </div>
    </div>
  );
}

export default BuilderPanel;
