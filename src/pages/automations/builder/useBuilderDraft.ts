/**
 * The automation being composed in the builder sheet: the trigger, the
 * conditions, the actions with their delays, the timers and the name, which picker is open, and
 * whether the sheet itself is open. Nothing here talks to Home Assistant;
 * saving is `useAutomationSave`.
 */
import React from 'react';
import type {
  ActionOption,
  BuilderMenuKind,
  BuilderRecord,
  ConditionLogic,
  ConditionOption,
  EventOption,
  PickedOption,
} from '../automationTypes';
import { recordActions } from '../automationTypes';

export function useBuilderDraft() {
  const [event, setEvent] = React.useState<EventOption | null>(null);
  // The actions in the order they run, each with its own delay.
  const [actions, setActions] = React.useState<ActionOption[]>([]);
  // Which action the action picker replaces; null adds one at the end.
  const [actionMenuIndex, setActionMenuIndex] = React.useState<number | null>(null);
  const [conditions, setConditions] = React.useState<ConditionOption[]>([]);
  const [conditionLogic, setConditionLogic] = React.useState<ConditionLogic>('and');
  const [showCondition, setShowCondition] = React.useState(false);
  const [conditionMenuIndex, setConditionMenuIndex] = React.useState<number | null>(null);
  const [activeMenu, setActiveMenu] = React.useState<BuilderMenuKind | null>(null);
  const [automationName, setAutomationName] = React.useState('');
  const [eventTime, setEventTime] = React.useState('19:00');
  const [eventPersistenceSeconds, setEventPersistenceSeconds] = React.useState(0);
  const [conditionPersistenceSeconds, setConditionPersistenceSeconds] = React.useState(0);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [builderError, setBuilderError] = React.useState<string | null>(null);
  const [isBuilderOpen, setIsBuilderOpen] = React.useState(false);

  React.useEffect(() => {
    if (!activeMenu || typeof window === 'undefined') {
      return;
    }
    const onKeyDown = (eventKey: KeyboardEvent) => {
      if (eventKey.key === 'Escape') {
        setActiveMenu(null);
        setConditionMenuIndex(null);
        setActionMenuIndex(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMenu]);

  const resetBuilder = React.useCallback(() => {
    setEvent(null);
    setActions([]);
    setActionMenuIndex(null);
    setConditions([]);
    setConditionLogic('and');
    setShowCondition(false);
    setConditionMenuIndex(null);
    setAutomationName('');
    setEventTime('19:00');
    setEventPersistenceSeconds(0);
    setConditionPersistenceSeconds(0);
    setEditingId(null);
    setBuilderError(null);
    setActiveMenu(null);
  }, []);

  const closeBuilder = React.useCallback(() => {
    setActiveMenu(null);
    setConditionMenuIndex(null);
    setActionMenuIndex(null);
    setIsBuilderOpen(false);
  }, []);

  const closeMenu = React.useCallback(() => {
    setActiveMenu(null);
    setConditionMenuIndex(null);
    setActionMenuIndex(null);
  }, []);

  const selectMenuItem = React.useCallback(
    (item: PickedOption) => {
      if (activeMenu === 'event') {
        setEvent(item);
        if (item.triggerType === 'time') {
          setEventTime(item.defaultTime ?? '19:00');
        }
        const supportsPersistence =
          item?.triggerType === 'state' ||
          item?.triggerType === 'numeric' ||
          item?.triggerConfig?.trigger === 'state';
        if (!supportsPersistence) {
          setEventPersistenceSeconds(0);
        }
      } else if (activeMenu === 'condition') {
        setConditions((current) => {
          if (conditionMenuIndex === null || conditionMenuIndex < 0) {
            return [...current, item];
          }
          if (conditionMenuIndex >= current.length) {
            return [...current, item];
          }
          const next = [...current];
          next[conditionMenuIndex] = item;
          return next;
        });
        setShowCondition(true);
        setConditionMenuIndex(null);
      } else if (activeMenu === 'action') {
        // Another action picked in place of one keeps that one's delay.
        setActions((current) => {
          if (actionMenuIndex === null || actionMenuIndex < 0 || actionMenuIndex >= current.length) {
            return [...current, { ...item, delaySeconds: 0 }];
          }
          return current.map((existing, index) =>
            index === actionMenuIndex ? { ...item, delaySeconds: existing.delaySeconds ?? 0 } : existing,
          );
        });
        setActionMenuIndex(null);
      }
      setBuilderError(null);
      setActiveMenu(null);
    },
    [actionMenuIndex, activeMenu, conditionMenuIndex],
  );

  const openConditionMenuAt = React.useCallback((index: number) => {
    setConditionMenuIndex(index);
    setActiveMenu('condition');
  }, []);

  const addCondition = React.useCallback(() => {
    setShowCondition(true);
    setConditionMenuIndex(null);
    setActiveMenu('condition');
  }, []);

  const removeConditionAt = React.useCallback((index: number) => {
    setConditions((current) => {
      const next = current.filter((_, itemIndex) => itemIndex !== index);
      if (next.length === 0) {
        setShowCondition(false);
        setConditionPersistenceSeconds(0);
      }
      return next;
    });
  }, []);

  // A condition whose own values were edited in place (a window of the day,
  // days of the week); picking another one goes through the menu instead.
  const updateConditionAt = React.useCallback((index: number, option: ConditionOption) => {
    setConditions((current) =>
      index >= 0 && index < current.length
        ? current.map((item, itemIndex) => (itemIndex === index ? option : item))
        : current,
    );
    setBuilderError(null);
  }, []);

  // An action with a value edited in place (a thermostat's target, its delay).
  const updateActionAt = React.useCallback((index: number, option: ActionOption) => {
    setActions((current) =>
      index >= 0 && index < current.length
        ? current.map((item, itemIndex) => (itemIndex === index ? option : item))
        : current,
    );
    setBuilderError(null);
  }, []);

  const openActionMenuAt = React.useCallback((index: number) => {
    setActionMenuIndex(index);
    setActiveMenu('action');
  }, []);

  const addAction = React.useCallback(() => {
    setActionMenuIndex(null);
    setActiveMenu('action');
  }, []);

  const removeActionAt = React.useCallback((index: number) => {
    setActions((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setBuilderError(null);
  }, []);

  const clearConditions = React.useCallback(() => {
    setConditions([]);
    setConditionLogic('and');
    setConditionPersistenceSeconds(0);
    setShowCondition(false);
    setConditionMenuIndex(null);
  }, []);

  const openNewAutomation = React.useCallback(() => {
    // An unsaved new draft is kept for when the sheet opens again; an edit of
    // an existing automation is not a new one.
    if (editingId) {
      resetBuilder();
    }
    setIsBuilderOpen(true);
  }, [editingId, resetBuilder]);

  const editAutomation = React.useCallback((record: BuilderRecord) => {
    setEditingId(record.id);
    setAutomationName(record.name ?? '');
    setEvent(record.event ?? null);
    setEventTime(record.eventTime ?? record.event?.defaultTime ?? '19:00');
    const nextConditions = Array.isArray(record.conditions)
      ? record.conditions.filter((item) => item && typeof item === 'object')
      : record.condition
        ? [record.condition]
        : [];
    setConditions(nextConditions);
    setConditionLogic(record.conditionLogic === 'or' ? 'or' : 'and');
    setShowCondition(nextConditions.length > 0);
    setConditionPersistenceSeconds(
      Math.max(0, Number.parseInt(String(record.conditionPersistenceSeconds ?? 0), 10) || 0),
    );
    setEventPersistenceSeconds(
      Math.max(0, Number.parseInt(String(record.eventPersistenceSeconds ?? 0), 10) || 0),
    );
    setConditionMenuIndex(null);
    setActions(
      recordActions(record).map((item) => ({
        ...item,
        delaySeconds: Math.max(0, Number.parseInt(String(item.delaySeconds ?? 0), 10) || 0),
      })),
    );
    setActionMenuIndex(null);
    setBuilderError(null);
    setIsBuilderOpen(true);
  }, []);

  // Empties the draft and closes the sheet: after a save, a cancelled edit, or
  // when the record being edited is gone.
  const cancelEdit = React.useCallback(() => {
    resetBuilder();
    setIsBuilderOpen(false);
  }, [resetBuilder]);

  return {
    event,
    actions,
    conditions,
    conditionLogic,
    showCondition,
    activeMenu,
    automationName,
    eventTime,
    eventPersistenceSeconds,
    conditionPersistenceSeconds,
    editingId,
    builderError,
    isBuilderOpen,
    setActiveMenu,
    // The trigger with a value edited in place (a threshold).
    setEvent,
    setAutomationName,
    setEventTime,
    setConditionLogic,
    setEventPersistenceSeconds,
    setConditionPersistenceSeconds,
    setBuilderError,
    resetBuilder,
    closeBuilder,
    closeMenu,
    selectMenuItem,
    openConditionMenuAt,
    addCondition,
    removeConditionAt,
    updateConditionAt,
    updateActionAt,
    openActionMenuAt,
    addAction,
    removeActionAt,
    clearConditions,
    openNewAutomation,
    editAutomation,
    cancelEdit,
  };
}

export type BuilderDraftState = ReturnType<typeof useBuilderDraft>;
