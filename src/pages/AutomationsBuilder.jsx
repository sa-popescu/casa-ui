import React from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { DetailSheet } from '../components/compact';
import AutomationList from './automations/AutomationList';
import BuilderPanel from './automations/BuilderPanel';
import SearchControls from './automations/SearchControls';
import SelectionModal from './automations/SelectionModal';
import { joinAutomationEntries } from './automations/automationEntries';
import { useAutomationRecordsStore } from './automations/automationRecordsStore';
import { createHaAutomations } from './automations/ha/haAutomations';
import {
  createHaSafeId,
  toHaDurationFromSeconds,
  toHaAction,
  toHaCondition,
  toHaTrigger,
} from './automations/ha/haAutomationPayload';
import { applySearchStatusAndSort } from './automations/list/searchAndSort';
import {
  createActionOptions,
  createConditionOptions,
  createEventOptions,
} from './automations/options/entityOptions';
import { createTemplateEvents, withTemplates } from './automations/options/templateEvents';
import { buildTitle } from './automations/records/automationTitle';
import { useI18n } from '../i18n/I18nProvider';
import { HaAutomationEditor } from './automations/HaAutomationEditor';
import './automations/automations.css';

// The automation config route on the panel bridge. Home Assistant exposes
// automation CRUD only over REST (EditIdBasedConfigView), so this is the one
// path the workspace writes through, on either transport.
const AUTOMATION_CONFIG_PATH = 'config/automation/config';

function toErrorMessage(error, fallback) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return fallback;
}

function isValidTimeValue(value) {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value.trim());
}

// How long a builder record may point at an automation Home Assistant no
// longer has before it is dropped from the list.
const HA_MISSING_GRACE_MS = 60_000;

/**
 * @typedef {Object} AutomationsBuilderProps
 * @property {import('../types/ha').HaEntityStateMap=} haStates
 * @property {import('../services/haConnectionState').HaConnectionStatus=} haStatus
 * @property {boolean=} canManageAutomations
 * @property {boolean=} automationConfigChannelAvailable
 * @property {string=} currentUserId
 * @property {import('../components/dashboard/mainboard/useAdminGuards').HaServiceCaller=} onCallService
 * @property {import('../components/dashboard/mainboard/useAdminGuards').HaRestCaller=} onCallRest
 * @property {import('../components/dashboard/mainboard/useAdminGuards').HaApiCaller=} onCallApi
 */

/**
 * @param {AutomationsBuilderProps} props
 */
export function AutomationsBuilder({
  haStates = {},
  haStatus = 'disconnected',
  canManageAutomations = false,
  automationConfigChannelAvailable = false,
  currentUserId = '',
  onCallService,
  onCallRest,
  onCallApi,
}) {
  const { t, locale } = useI18n();
  const [event, setEvent] = React.useState(null);
  const [action, setAction] = React.useState(null);
  const [conditions, setConditions] = React.useState([]);
  const [conditionLogic, setConditionLogic] = React.useState('and');
  const [showCondition, setShowCondition] = React.useState(false);
  const [conditionMenuIndex, setConditionMenuIndex] = React.useState(null);
  const [activeMenu, setActiveMenu] = React.useState(null);
  const [automationName, setAutomationName] = React.useState('');
  const [eventTime, setEventTime] = React.useState('19:00');
  const [eventPersistenceSeconds, setEventPersistenceSeconds] = React.useState(0);
  const [conditionPersistenceSeconds, setConditionPersistenceSeconds] = React.useState(0);
  const [actionDelaySeconds, setActionDelaySeconds] = React.useState(0);
  const [editingId, setEditingId] = React.useState(null);
  const [builderError, setBuilderError] = React.useState(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isBuilderOpen, setIsBuilderOpen] = React.useState(false);
  // An automation made outside the builder, open in its own editor.
  const [haEditing, setHaEditing] = React.useState(null);

  const [busyKey, setBusyKey] = React.useState(null);
  const [deletingId, setDeletingId] = React.useState(null);
  const [listError, setListError] = React.useState(null);

  const [searchQuery, setSearchQuery] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [sourceFilter, setSourceFilter] = React.useState('all');
  const [sortBy, setSortBy] = React.useState('recent');

  const connected = haStatus === 'connected';
  const hasHaSnapshot = connected && Object.keys(haStates).length > 0;

  // The builder's records are shared through Home Assistant; writing them
  // takes an administrator, like writing the automations themselves.
  const {
    records: savedAutomations,
    syncState,
    updateRecords,
    retry: retrySync,
  } = useAutomationRecordsStore({
    connected,
    callApi: onCallApi ?? null,
    canWrite: canManageAutomations,
    userId: currentUserId,
  });

  // Writing an automation needs three things at once: a live connection, a
  // transport that carries the automation config route, and an administrator
  // session. Each missing one gets its own message rather than a dead button.
  const canWriteAutomations = Boolean(
    connected && automationConfigChannelAvailable && canManageAutomations && onCallRest,
  );
  const writeBlockedReason = React.useMemo(() => {
    if (!connected || canWriteAutomations) {
      return null;
    }
    if (!canManageAutomations) {
      return t('automations.write.adminRequired');
    }
    return t('automations.write.channelUnavailable');
  }, [canManageAutomations, canWriteAutomations, connected, t]);
  const canSave = Boolean(
    event &&
      action &&
      action.serviceDomain &&
      action.serviceName &&
      canWriteAutomations &&
      !isSaving &&
      (!showCondition || conditions.length > 0) &&
      (event.triggerType !== 'time' || isValidTimeValue(eventTime)),
  );

  const haAutomations = React.useMemo(
    () => createHaAutomations(haStates, locale),
    [haStates, locale],
  );

  const entries = React.useMemo(
    () => joinAutomationEntries(savedAutomations, haAutomations),
    [haAutomations, savedAutomations],
  );

  const eventOptions = React.useMemo(
    () =>
      withTemplates(
        createEventOptions(haStates, t, locale),
        createTemplateEvents(t),
        'tpl-event',
      ),
    [haStates, locale, t],
  );
  // Conditions and actions have no templates: they can only ever name an entity
  // this home actually has, so the live registry is the whole list.
  const conditionOptions = React.useMemo(
    () => createConditionOptions(haStates, t, locale),
    [haStates, locale, t],
  );
  const actionOptions = React.useMemo(
    () => createActionOptions(haStates, t, locale),
    [haStates, locale, t],
  );

  const menuMap = React.useMemo(
    () => ({
      event: { title: t('automations.menu.selectEvent'), options: eventOptions },
      condition: { title: t('automations.menu.selectCondition'), options: conditionOptions },
      action: { title: t('automations.menu.selectAction'), options: actionOptions },
    }),
    [actionOptions, conditionOptions, eventOptions, t],
  );

  const activeMenuData = activeMenu ? menuMap[activeMenu] : null;

  const filteredEntries = React.useMemo(
    () =>
      applySearchStatusAndSort({
        records: entries.filter((entry) =>
          sourceFilter === 'ha' ? !entry.record : sourceFilter === 'local' ? Boolean(entry.record) : true,
        ),
        query: searchQuery,
        statusFilter,
        sortBy,
        getSearchText: (entry) =>
          `${entry.name} ${entry.ha?.entityId ?? ''} ${entry.ha?.configId ?? ''} ${entry.record ? buildTitle(entry.record, t) : ''} ${entry.record?.eventTime ?? ''} ${entry.record?.manualEventType ?? ''}`,
        // Active means Home Assistant reports the automation on. A record that
        // is not linked yet has no status to filter by.
        getIsActive: (entry) => entry.ha?.state === 'on',
        getRecentTs: (entry) => Math.max(entry.record?.updatedAt ?? 0, entry.ha?.lastTriggered ?? 0),
        getLastTriggerTs: (entry) => entry.ha?.lastTriggered ?? 0,
        getName: (entry) => entry.name,
        locale,
      }),
    [entries, locale, searchQuery, sortBy, sourceFilter, statusFilter, t],
  );

  React.useEffect(() => {
    if (!activeMenu || typeof window === 'undefined') {
      return;
    }
    const onKeyDown = (eventKey) => {
      if (eventKey.key === 'Escape') {
        setActiveMenu(null);
        setConditionMenuIndex(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMenu]);

  // A record whose automation Home Assistant no longer has (deleted in Home
  // Assistant itself) leaves the list after a grace period. Only a writer
  // prunes, and only against a snapshot that has automations at all, so a
  // Home Assistant still starting up cannot empty the shared list.
  const missingSinceRef = React.useRef(new Map());
  React.useEffect(() => {
    if (!hasHaSnapshot || !canManageAutomations || haAutomations.length === 0) {
      missingSinceRef.current = new Map();
      return;
    }
    const now = Date.now();
    const next = new Map();
    const expired = new Set();
    entries.forEach((entry) => {
      if (entry.ha || !entry.record?.haConfigId) return;
      const since = missingSinceRef.current.get(entry.record.id) ?? now;
      if (now - since >= HA_MISSING_GRACE_MS) expired.add(entry.record.id);
      else next.set(entry.record.id, since);
    });
    missingSinceRef.current = next;
    if (expired.size > 0) {
      updateRecords((current) => current.filter((record) => !expired.has(record.id)));
    }
  }, [canManageAutomations, entries, haAutomations.length, hasHaSnapshot, updateRecords]);

  const resetBuilder = React.useCallback(() => {
    setEvent(null);
    setAction(null);
    setConditions([]);
    setConditionLogic('and');
    setShowCondition(false);
    setConditionMenuIndex(null);
    setAutomationName('');
    setEventTime('19:00');
    setEventPersistenceSeconds(0);
    setConditionPersistenceSeconds(0);
    setActionDelaySeconds(0);
    setEditingId(null);
    setBuilderError(null);
    setActiveMenu(null);
  }, []);

  const closeBuilder = React.useCallback(() => {
    setActiveMenu(null);
    setConditionMenuIndex(null);
    setIsBuilderOpen(false);
  }, []);

  React.useEffect(() => {
    if (!editingId) {
      return;
    }
    const stillExists = savedAutomations.some((record) => record.id === editingId);
    if (!stillExists) {
      resetBuilder();
      setIsBuilderOpen(false);
    }
  }, [editingId, resetBuilder, savedAutomations]);

  const selectMenuItem = React.useCallback(
    (item) => {
      if (activeMenu === 'event') {
        setEvent(item);
        if (item.triggerType === 'time') {
          setEventTime(item.defaultTime ?? '19:00');
        }
        const supportsPersistence =
          item?.triggerType === 'state' || item?.triggerConfig?.trigger === 'state';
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
        setAction(item);
      }
      setBuilderError(null);
      setActiveMenu(null);
    },
    [activeMenu, conditionMenuIndex],
  );

  const openConditionMenuAt = React.useCallback((index) => {
    setConditionMenuIndex(index);
    setActiveMenu('condition');
  }, []);

  const addCondition = React.useCallback(() => {
    setShowCondition(true);
    setConditionMenuIndex(null);
    setActiveMenu('condition');
  }, []);

  const removeConditionAt = React.useCallback((index) => {
    setConditions((current) => {
      const next = current.filter((_, itemIndex) => itemIndex !== index);
      if (next.length === 0) {
        setShowCondition(false);
        setConditionPersistenceSeconds(0);
      }
      return next;
    });
  }, []);

  const clearConditions = React.useCallback(() => {
    setConditions([]);
    setConditionLogic('and');
    setConditionPersistenceSeconds(0);
    setShowCondition(false);
    setConditionMenuIndex(null);
  }, []);

  // One entry point for both transports. The caller passes a method and a
  // config id; whether the request travels through the panel bridge or the
  // direct connection was decided upstream.
  const callAutomationConfig = React.useCallback(
    async (method, configId, payload) => {
      if (typeof onCallRest !== 'function') {
        throw new Error(t('automations.error.writeChannelUnavailable'));
      }
      return onCallRest(method, `${AUTOMATION_CONFIG_PATH}/${configId}`, payload);
    },
    [onCallRest, t],
  );

  const saveAutomationConfigOnHa = React.useCallback(
    async (configId, payload) => {
      try {
        await callAutomationConfig('POST', configId, payload);
      } catch (error) {
        throw new Error(
          t('automations.error.saveRequestFailed', {
            message: toErrorMessage(error, t('automations.error.saveFallback')),
          }),
        );
      }
    },
    [callAutomationConfig, t],
  );

  const deleteAutomationConfigOnHa = React.useCallback(
    async (configId) => {
      try {
        await callAutomationConfig('DELETE', configId);
      } catch (error) {
        throw new Error(
          t('automations.error.deleteRequestFailed', {
            message: toErrorMessage(error, t('automations.error.deleteFallback')),
          }),
        );
      }
    },
    [callAutomationConfig, t],
  );

  const saveAutomation = React.useCallback(async () => {
    if (!event || !action || isSaving) {
      return;
    }
    if (!canWriteAutomations) {
      setBuilderError(writeBlockedReason ?? t('automations.error.writeChannelUnavailable'));
      return;
    }

    const actionConfig = toHaAction(action);

    if (showCondition && conditions.length === 0) {
      setBuilderError(t('automations.error.conditionRequired'));
      return;
    }
    if (!actionConfig) {
      setBuilderError(t('automations.error.invalidAction'));
      return;
    }

    const now = Date.now();
    const currentRecord =
      editingId && savedAutomations.length > 0
        ? savedAutomations.find((record) => record.id === editingId) ?? null
        : null;

    const normalizedEventPersistence = Math.max(
      0,
      Number.parseInt(String(eventPersistenceSeconds ?? 0), 10) || 0,
    );
    const normalizedConditionPersistence = Math.max(
      0,
      Number.parseInt(String(conditionPersistenceSeconds ?? 0), 10) || 0,
    );
    const normalizedActionDelay = Math.max(
      0,
      Number.parseInt(String(actionDelaySeconds ?? 0), 10) || 0,
    );

    const effectiveEventTime =
      event.triggerType === 'time'
        ? eventTime.trim() || event.defaultTime || '19:00'
        : null;

    if (event.triggerType === 'time' && !isValidTimeValue(effectiveEventTime)) {
      setBuilderError(t('automations.error.invalidTime'));
      return;
    }

    const title =
      automationName.trim() ||
      buildTitle({
        event,
        eventTime: effectiveEventTime,
        conditions,
        conditionLogic,
        action,
        showCondition,
      }, t);
    const haConfigId = currentRecord?.haConfigId ?? createHaSafeId(title);
    const manualEventType =
      event.triggerType === 'manual_event'
        ? currentRecord?.manualEventType ?? `ha_dashboard_manual_${haConfigId}`
        : null;
    const trigger = toHaTrigger(event, {
      timeAt: effectiveEventTime ?? undefined,
      manualEventType: manualEventType ?? undefined,
      persistenceSeconds: normalizedEventPersistence,
    });

    if (!trigger) {
      setBuilderError(t('automations.error.invalidEvent'));
      return;
    }

    const selectedConditions = showCondition ? conditions : [];
    const effectiveConditionPersistence = showCondition
      ? normalizedConditionPersistence
      : 0;
    const mappedConditions = selectedConditions.map((item) =>
      toHaCondition(item, { persistenceSeconds: effectiveConditionPersistence }),
    );
    if (showCondition && mappedConditions.some((item) => !item)) {
      setBuilderError(t('automations.error.invalidConditions'));
      return;
    }

    const payloadConditions = !showCondition
      ? []
      : conditionLogic === 'or'
        ? [{ condition: 'or', conditions: mappedConditions }]
        : mappedConditions;

    const actionSequence = [];
    const delayDuration = toHaDurationFromSeconds(normalizedActionDelay);
    if (delayDuration) {
      actionSequence.push({ delay: delayDuration });
    }
    actionSequence.push(actionConfig);

    const payload = {
      id: haConfigId,
      alias: title,
      // Stored inside the Home Assistant automation config, so it must not
      // depend on the locale the author happened to be using.
      description: 'Created from the Casa UI dashboard builder',
      trigger: [trigger],
      condition: payloadConditions,
      action: actionSequence,
      mode: 'single',
    };

    setIsSaving(true);
    setBuilderError(null);

    try {
      // Home Assistant reloads the automation itself in the post-write hook of
      // the config view, so no automation.reload service call is needed here.
      await saveAutomationConfigOnHa(haConfigId, payload);

      const linked =
        haAutomations.find((entry) => entry.configId === haConfigId) ??
        (currentRecord?.linkedHaEntityId
          ? haAutomations.find((entry) => entry.entityId === currentRecord.linkedHaEntityId) ?? null
          : null);

      // The definition only. Whether the automation is on and when it last
      // ran is read from Home Assistant's live states, never stored.
      const nextRecord = {
        id: editingId ?? `aut-${now}-${Math.round(Math.random() * 10000)}`,
        name: title,
        event,
        conditions: showCondition ? conditions : [],
        condition: showCondition ? conditions[0] ?? null : null,
        conditionLogic,
        action,
        showCondition,
        updatedAt: now,
        createdAt: currentRecord?.createdAt ?? now,
        eventTime: effectiveEventTime,
        eventPersistenceSeconds: normalizedEventPersistence,
        conditionPersistenceSeconds: effectiveConditionPersistence,
        actionDelaySeconds: normalizedActionDelay,
        manualEventType,
        haConfigId,
        linkedHaEntityId: linked?.entityId ?? currentRecord?.linkedHaEntityId ?? null,
      };

      if (editingId) {
        updateRecords((current) =>
          current.map((record) => (record.id === editingId ? nextRecord : record)),
        );
      } else {
        updateRecords((current) => [nextRecord, ...current]);
      }

      resetBuilder();
      setIsBuilderOpen(false);
    } catch (error) {
      setBuilderError(toErrorMessage(error, t('automations.error.saveFallback')));
    } finally {
      setIsSaving(false);
    }
  }, [
    action,
    actionDelaySeconds,
    automationName,
    canWriteAutomations,
    conditionLogic,
    conditionPersistenceSeconds,
    conditions,
    editingId,
    event,
    eventPersistenceSeconds,
    eventTime,
    haAutomations,
    isSaving,
    resetBuilder,
    saveAutomationConfigOnHa,
    savedAutomations,
    showCondition,
    t,
    updateRecords,
    writeBlockedReason,
  ]);

  const openNewAutomation = React.useCallback(() => {
    // An unsaved new draft is kept for when the sheet opens again; an edit of
    // an existing automation is not a new one.
    if (editingId) {
      resetBuilder();
    }
    setIsBuilderOpen(true);
  }, [editingId, resetBuilder]);

  const editAutomation = React.useCallback((record) => {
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
    setActionDelaySeconds(
      Math.max(0, Number.parseInt(String(record.actionDelaySeconds ?? 0), 10) || 0),
    );
    setConditionMenuIndex(null);
    setAction(record.action ?? null);
    setBuilderError(null);
    setIsBuilderOpen(true);
  }, []);

  const cancelEdit = React.useCallback(() => {
    resetBuilder();
    setIsBuilderOpen(false);
  }, [resetBuilder]);

  const deleteAutomation = React.useCallback(
    async (automationId) => {
      const target = savedAutomations.find((record) => record.id === automationId);
      if (!target) {
        return;
      }
      if (target.haConfigId && !canWriteAutomations) {
        setListError(writeBlockedReason ?? t('automations.error.writeChannelUnavailable'));
        return;
      }

      setListError(null);
      setDeletingId(automationId);

      try {
        if (target.haConfigId) {
          // The config view removes the entity from the registry in its own
          // post-write hook, so the record goes only after HA confirmed.
          await deleteAutomationConfigOnHa(target.haConfigId);
        }

        updateRecords((current) => current.filter((record) => record.id !== automationId));
        if (editingId === automationId) {
          resetBuilder();
          setIsBuilderOpen(false);
        }
      } catch (error) {
        setListError(toErrorMessage(error, t('automations.error.deleteFallback')));
      } finally {
        setDeletingId(null);
      }
    },
    [
      canWriteAutomations,
      deleteAutomationConfigOnHa,
      editingId,
      resetBuilder,
      savedAutomations,
      t,
      updateRecords,
      writeBlockedReason,
    ],
  );

  // Nothing is written locally here on purpose. The service call either lands
  // and the next state snapshot moves the switch, or it does not and the
  // switch never claimed otherwise.
  const toggleAutomation = React.useCallback(
    async (entry) => {
      if (!connected || !onCallService || !entry.ha) {
        return;
      }
      setBusyKey(entry.key);
      setListError(null);
      try {
        const ok = await onCallService(
          'automation',
          entry.ha.state === 'on' ? 'turn_off' : 'turn_on',
          { entity_id: entry.ha.entityId },
        );
        if (!ok) {
          setListError(t('automations.error.toggleFailed'));
        }
      } catch (error) {
        setListError(toErrorMessage(error, t('automations.error.toggleFailed')));
      } finally {
        setBusyKey(null);
      }
    },
    [connected, onCallService, t],
  );

  // Every automation is run the same way, manual event trigger included:
  // automation.trigger executes the automation itself and honours its
  // conditions. The last run time then comes from the entity, measured, rather
  // than from the moment this button was pressed.
  const runAutomation = React.useCallback(
    async (entry) => {
      if (!connected || !onCallService) {
        return;
      }
      if (!entry.ha) {
        setListError(t('automations.error.entityNotReady'));
        return;
      }

      setBusyKey(entry.key);
      setListError(null);
      try {
        const ok = await onCallService('automation', 'trigger', {
          entity_id: entry.ha.entityId,
          skip_condition: false,
        });
        if (!ok) {
          setListError(t('automations.error.runFallback'));
        }
      } catch (error) {
        setListError(toErrorMessage(error, t('automations.error.runFallback')));
      } finally {
        setBusyKey(null);
      }
    },
    [connected, onCallService, t],
  );

  const pluralRules = React.useMemo(() => new Intl.PluralRules(locale), [locale]);
  const countLabel = React.useMemo(() => {
    const count = entries.length;
    const form = pluralRules.select(count);
    if (form === 'one') return t('automations.count.one', { count });
    return form === 'few' ? t('automations.count.few', { count }) : t('automations.count.other', { count });
  }, [entries.length, pluralRules, t]);
  const activeCount = entries.filter((entry) => entry.ha?.state === 'on').length;

  // Members read the shared list; saying so beats buttons that silently fail.
  let syncNotice = null;
  if (connected && !canManageAutomations) {
    syncNotice = { tone: 'info', text: t('automations.sync.readOnly') };
  } else if (syncState === 'pending') {
    syncNotice = { tone: 'warning', text: t('automations.sync.pending'), retry: connected };
  } else if (syncState === 'unsupported') {
    syncNotice = { tone: 'warning', text: t('automations.sync.unsupported') };
  } else if (!connected) {
    syncNotice = { tone: 'info', text: t('automations.sync.offline') };
  }

  const narrativePreview = React.useMemo(() => {
    const eventText = event
      ? event.triggerType === 'time' && isValidTimeValue(eventTime)
        ? t('automations.preview.eventAtTime', { label: event.label, time: eventTime })
        : event.label
      : t('automations.preview.selectEvent');

    const eventPersistenceText =
      eventPersistenceSeconds > 0
        ? t('automations.preview.persistence', { seconds: eventPersistenceSeconds })
        : '';

    const selectedConditions = showCondition ? conditions : [];
    const conditionText =
      showCondition && selectedConditions.length > 0
        ? t('automations.preview.condition', {
            conditions: selectedConditions
              .map((item) => item?.label ?? t('automations.preview.selectCondition'))
              .join(
                t(
                  conditionLogic === 'or'
                    ? 'automations.logic.joinOr'
                    : 'automations.logic.joinAnd',
                ),
              ),
            validity:
              conditionPersistenceSeconds > 0
                ? t('automations.preview.conditionValidity', {
                    seconds: conditionPersistenceSeconds,
                  })
                : '',
          })
        : '';

    const actionText = action ? action.label : t('automations.preview.selectAction');
    const delayText =
      actionDelaySeconds > 0
        ? t('automations.preview.delay', { seconds: actionDelaySeconds })
        : '';

    return t('automations.preview.sentence', {
      event: eventText,
      persistence: eventPersistenceText,
      condition: conditionText,
      delay: delayText,
      action: actionText,
    });
  }, [
    action,
    actionDelaySeconds,
    conditionLogic,
    conditionPersistenceSeconds,
    conditions,
    event,
    eventPersistenceSeconds,
    eventTime,
    showCondition,
    t,
  ]);

  return (
    <div className="cx-page cx-automations">
      <header className="cx-page__header">
        <div className="cx-page__titles">
          <h1 className="cx-page__title">{t('automations.title')}</h1>
          <span className="cx-page__subtitle">
            {countLabel}
            {entries.length > 0 ? ` · ${t('automations.summary.activeRatio', { active: activeCount, total: entries.length })}` : ''}
          </span>
        </div>
        <button type="button" className="cx-header-button" onClick={openNewAutomation}>
          <Plus size={18} strokeWidth={2} aria-hidden="true" />
          {t('automations.newAutomation')}
        </button>
      </header>

      {syncNotice ? (
        <div className="cx-automations-notice" data-tone={syncNotice.tone} role="status">
          <p>{syncNotice.text}</p>
          {syncNotice.retry ? (
            <button type="button" className="cx-automations-action" onClick={() => void retrySync()}>
              {t('automations.sync.retry')}
            </button>
          ) : null}
        </div>
      ) : null}

      <SearchControls
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sourceFilter={sourceFilter}
        onSourceFilterChange={setSourceFilter}
      />

      {listError ? (
        <p className="cx-automations-notice" data-tone="danger" role="alert">{listError}</p>
      ) : null}

      <AutomationList
        entries={filteredEntries}
        totalCount={entries.length}
        connected={connected}
        canWrite={canWriteAutomations}
        busyKey={busyKey}
        deletingId={deletingId}
        onToggle={toggleAutomation}
        onRun={runAutomation}
        onEdit={editAutomation}
        onEditHa={setHaEditing}
        onDelete={deleteAutomation}
      />

      <HaAutomationEditor
        automation={haEditing}
        canWrite={canWriteAutomations}
        writeBlockedReason={writeBlockedReason}
        onCallRest={onCallRest}
        onClose={() => setHaEditing(null)}
        onSaved={() => setListError(null)}
      />

      <DetailSheet
        open={isBuilderOpen}
        onClose={closeBuilder}
        title={editingId ? t('automations.builder.editTitle') : t('automations.newAutomation')}
        icon={Sparkles}
        tone="cool"
        closeLabel={t('automations.builder.close')}
      >
        <BuilderPanel
          automationName={automationName}
          onAutomationNameChange={(value) => {
            setAutomationName(value);
            setBuilderError(null);
          }}
          event={event}
          eventTime={eventTime}
          onEventTimeChange={(value) => {
            setEventTime(value);
            setBuilderError(null);
          }}
          conditions={conditions}
          conditionLogic={conditionLogic}
          onConditionLogicChange={(value) => setConditionLogic(value === 'or' ? 'or' : 'and')}
          onOpenConditionMenuAt={openConditionMenuAt}
          onAddCondition={addCondition}
          onRemoveCondition={removeConditionAt}
          onClearConditions={clearConditions}
          action={action}
          showCondition={showCondition}
          onOpenEventMenu={() => setActiveMenu('event')}
          onOpenActionMenu={() => setActiveMenu('action')}
          onShowCondition={addCondition}
          eventPersistenceSeconds={eventPersistenceSeconds}
          onEventPersistenceSecondsChange={(value) => {
            setEventPersistenceSeconds(value);
            setBuilderError(null);
          }}
          conditionPersistenceSeconds={conditionPersistenceSeconds}
          onConditionPersistenceSecondsChange={(value) => {
            setConditionPersistenceSeconds(value);
            setBuilderError(null);
          }}
          actionDelaySeconds={actionDelaySeconds}
          onActionDelaySecondsChange={(value) => {
            setActionDelaySeconds(value);
            setBuilderError(null);
          }}
          canSave={canSave}
          onSave={saveAutomation}
          onReset={resetBuilder}
          editingId={editingId}
          onCancelEdit={cancelEdit}
          connected={connected}
          isSaving={isSaving}
          saveError={builderError}
          writeBlockedReason={writeBlockedReason}
          narrativePreview={narrativePreview}
        />
      </DetailSheet>

      <SelectionModal
        isOpen={Boolean(activeMenuData)}
        kind={activeMenu}
        title={activeMenuData?.title ?? ''}
        options={activeMenuData?.options ?? []}
        connected={connected}
        onSelect={selectMenuItem}
        onClose={() => {
          setActiveMenu(null);
          setConditionMenuIndex(null);
        }}
      />
    </div>
  );
}

export default AutomationsBuilder;
