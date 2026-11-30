/**
 * The shapes the Automations page passes around: what the builder offers to
 * pick (a trigger, a condition, an action), and a builder record as the page
 * reads it, and the one helper that reads a record's actions.
 */
import type { useI18n } from '../../i18n/I18nProvider';
import type { AutomationEntry } from './automationEntries';
import type { AutomationRecord } from './automationRecordsStore';

export type Translate = ReturnType<typeof useI18n>['t'];

// What every pickable entry of the builder shows and is searched by.
export type BuilderOption = {
  id: string;
  label: string;
  icon: string;
  description: string;
  keywords: string;
  group: string;
  // 'ha' for a live entity of this home, 'template' for a suggested trigger.
  source?: string;
  entityId?: string;
  domain?: string;
  // How the option reads inside a sentence ("when …, then turn on …"), when
  // that is not its label with a capital: the label starts the pill, the
  // phrase sits mid-sentence. Options saved before it existed use the label.
  phrase?: string;
  // What the picker sorts by, when not the label.
  sortKey?: string;
};

// A trigger as Home Assistant takes it, in its own key names.
export type TriggerConfig = Record<string, unknown>;

// A threshold on a number an entity reports: above or below a value chosen in
// the builder, in the entity's own unit.
export type NumericThreshold = {
  direction: 'above' | 'below';
  value: number;
  unit?: string;
};

export type EventOption = BuilderOption & {
  // 'numeric' is a threshold (see `numeric`), written as a numeric_state trigger.
  triggerType?: string;
  numeric?: NumericThreshold;
  entityName?: string;
  defaultTime?: string;
  triggerConfig?: TriggerConfig;
};

// 'state' checks an entity (the default, and every condition saved before the
// others existed); 'numeric' a number it reports against a threshold; 'time'
// is a window of the day; 'weekday' is days of the week.
export type ConditionKind = 'state' | 'numeric' | 'time' | 'weekday';

export type ConditionOption = BuilderOption & {
  expectedState?: string;
  conditionType?: ConditionKind;
  // 'time': HH:MM, a window that may cross midnight.
  after?: string;
  before?: string;
  // 'weekday': Home Assistant's day keys, mon … sun.
  weekdays?: string[];
  // 'numeric': the threshold, and the entity's name its label is written from.
  numeric?: NumericThreshold;
  entityName?: string;
};

export type ActionOption = BuilderOption & {
  serviceDomain?: string;
  serviceName?: string;
  serviceData?: Record<string, unknown>;
  // An action with a value chosen in the builder (a thermostat's target), and
  // the entity's name its label is written again from when the value changes.
  valueKind?: 'temperature';
  entityName?: string;
  // Seconds to wait before this action, after the one before it (or after the
  // trigger, for the first).
  delaySeconds?: number;
};

// An entry as a picker hands it back. The picker that is open says which of
// the three it is, so the fields of all of them are optional here.
export type PickedOption = EventOption & ConditionOption & ActionOption;

export type ConditionLogic = 'and' | 'or';

/**
 * The actions of a record in order, each with its delay: its `actions`, or
 * for a record written before there could be several, its one action with the
 * record's delay.
 */
export function recordActions(record: {
  action?: ActionOption | null;
  actions?: unknown;
  actionDelaySeconds?: number;
}): ActionOption[] {
  if (Array.isArray(record.actions)) {
    const actions = record.actions.filter(
      (item): item is ActionOption => Boolean(item) && typeof item === 'object',
    );
    if (actions.length > 0) return actions;
  }
  if (!record.action) return [];
  return [{ ...record.action, delaySeconds: record.actionDelaySeconds ?? record.action.delaySeconds ?? 0 }];
}

// Which of the three pickers is open.
export type BuilderMenuKind = 'event' | 'condition' | 'action';

/**
 * A builder record with the fields the builder itself wrote. The store's own
 * type names only what merging needs (id, updatedAt, haConfigId); every record
 * reaches the page through `normalizeSavedRecord` or was written by the
 * builder, so an event and an action are always there.
 */
export type BuilderRecord = AutomationRecord & {
  name?: string;
  event: EventOption;
  conditions?: ConditionOption[];
  condition?: ConditionOption | null;
  conditionLogic?: string;
  // The first action, kept for records written before there could be several
  // and for anything that reads only one.
  action: ActionOption;
  // Every action, in order, each with its own delay. Missing on records
  // written before, where `action` and `actionDelaySeconds` are the whole of it.
  actions?: ActionOption[];
  showCondition?: boolean;
  createdAt?: number;
  eventTime?: string | null;
  eventPersistenceSeconds?: number;
  conditionPersistenceSeconds?: number;
  actionDelaySeconds?: number;
  manualEventType?: string | null;
  linkedHaEntityId?: string | null;
};

// One row of the list, its record seen as the builder wrote it.
export type BuilderEntry = Omit<AutomationEntry, 'record'> & { record: BuilderRecord | null };
