import { useCallback, useMemo, useState } from 'react';
import { ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { HaArea } from '../../../hooks/useHaLiveConnection';
import { useHouseModes, type HouseModesCaller, type HouseModesFailure } from '../../../hooks/useHouseModes';
import {
  HOUSE_MODE_LIMITS,
  findHouseModeDraftIssue,
  removeHouseMode,
  type HouseMode,
  type HouseModesSnapshot,
} from '../../../services/houseModes';
import type { MockEntityStateMap } from '../../../types/ha';
import { HOUSE_MODE_ICON_COMPONENTS } from '../../../compact/modes/modeIcons';
import { HouseModeEditor } from './HouseModeEditor';
import { createHouseMode, entityOptionsFor, hasPersons } from './houseModesEditorModel';
import { describeHouseModeAction, describeHouseModeTriggers, houseModeSummary, type HouseModeNames } from './houseModeText';
import './houseModes.css';

export type SettingsHouseModesSectionProps = {
  callApi: HouseModesCaller | undefined;
  connected: boolean;
  /** A Home Assistant administrator: the integration lets only them save. */
  canEdit: boolean;
  areas: readonly HaArea[];
  states: MockEntityStateMap;
};

type Session = {
  modeId: string;
  draft: HouseMode[];
  // The list the draft started from; the save names its fingerprint.
  base: HouseModesSnapshot;
  isNew: boolean;
  saving: boolean;
  message: { key: TranslationKey; tone: 'info' | 'error' } | null;
};

const STATUS_KEYS: Record<'loading' | 'offline' | 'unsupported' | 'unauthorized' | 'error', TranslationKey> = {
  loading: 'houseModes.settings.loading',
  offline: 'houseModes.settings.offline',
  unsupported: 'houseModes.settings.unsupported',
  unauthorized: 'houseModes.settings.error',
  error: 'houseModes.settings.error',
};

const SAVE_FAILURE_KEYS: Record<HouseModesFailure, TranslationKey> = {
  offline: 'houseModes.editor.saveOffline',
  unsupported: 'houseModes.settings.unsupported',
  unauthorized: 'houseModes.editor.saveUnauthorized',
  not_found: 'houseModes.editor.saveFailed',
  error: 'houseModes.editor.saveFailed',
};

function sameModes(left: readonly HouseMode[], right: readonly HouseMode[]) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Settings › My home › Modes. Everyone sees what each mode does and when it
 * starts by itself; an administrator edits them, one mode at a time, and
 * saves the whole list with compare-and-set.
 */
export function SettingsHouseModesSection({ callApi, connected, canEdit, areas, states }: SettingsHouseModesSectionProps) {
  const { t, formatNumber } = useI18n();
  const { snapshot, status, activeModeId, reload, save } = useHouseModes({ callApi, connected });
  const [session, setSession] = useState<Session | null>(null);

  const names = useMemo<HouseModeNames>(() => {
    const areaNames = new Map(areas.map((area) => [area.area_id, area.name]));
    return {
      area: (areaId) => areaNames.get(areaId) ?? areaId,
      entity: (entityId) => {
        const name = states[entityId]?.rawAttributes?.friendly_name;
        return typeof name === 'string' && name.trim() ? name.trim() : entityId;
      },
      formatNumber,
    };
  }, [areas, formatNumber, states]);
  const entityOptions = useCallback((domains: readonly string[]) => entityOptionsFor(states, domains), [states]);
  const personsKnown = useMemo(() => hasPersons(states), [states]);

  if (status !== 'ready' || !snapshot) {
    const key = STATUS_KEYS[status === 'ready' ? 'loading' : status];
    return (
      <div className="hm-page">
        <section className="hm-card hm-state" role="status">
          <p>{t(key)}</p>
          {status === 'error' || status === 'unauthorized' ? (
            <button type="button" className="ui-button" onClick={() => void reload()}>
              <RefreshCw size={16} aria-hidden="true" />
              {t('houseModes.settings.retry')}
            </button>
          ) : null}
        </section>
      </div>
    );
  }

  const modeName = (modeId: string) => snapshot.modes.find((mode) => mode.id === modeId)?.name ?? modeId;

  if (session && canEdit) {
    const draftMode = session.draft.find((mode) => mode.id === session.modeId);
    if (draftMode) {
      const isDirty = session.isNew || !sameModes(session.draft, session.base.modes);
      const issue = findHouseModeDraftIssue(session.draft);
      const finish = async (modes: HouseMode[], basedOn: string) => {
        setSession((current) => (current ? { ...current, saving: true, message: null } : current));
        const outcome = await save(modes, basedOn);
        if (outcome.status === 'saved') {
          setSession(null);
          return;
        }
        if (outcome.status === 'conflict') {
          // Someone else saved first: their list is loaded, the edit is redone on it.
          const stillThere = outcome.snapshot.modes.some((mode) => mode.id === session.modeId);
          setSession(
            stillThere
              ? {
                  modeId: session.modeId,
                  draft: outcome.snapshot.modes,
                  base: outcome.snapshot,
                  isNew: false,
                  saving: false,
                  message: { key: 'houseModes.editor.conflict', tone: 'error' },
                }
              : null,
          );
          return;
        }
        setSession((current) => (current ? { ...current, saving: false, message: { key: SAVE_FAILURE_KEYS[outcome.reason], tone: 'error' } } : current));
      };
      return (
        <div className="hm-page">
          <HouseModeEditor
            mode={draftMode}
            modes={session.draft}
            areas={areas}
            entityOptions={entityOptions}
            hasPersons={personsKnown}
            isNew={session.isNew}
            isDirty={isDirty}
            isSaving={session.saving}
            canDelete={snapshot.modes.length > HOUSE_MODE_LIMITS.modesMin}
            canSave={issue === null}
            statusMessage={
              session.message
                ? t(session.message.key)
                : issue && isDirty
                  ? t('houseModes.editor.fixFirst')
                  : null
            }
            statusTone={session.message?.tone ?? 'info'}
            onChange={(mode) =>
              setSession((current) =>
                current ? { ...current, message: null, draft: current.draft.map((entry) => (entry.id === mode.id ? mode : entry)) } : current,
              )
            }
            onSave={() => void finish(session.draft, session.base.fingerprint)}
            onCancel={() => setSession(null)}
            onDelete={() => void finish(removeHouseMode(snapshot.modes, session.modeId), snapshot.fingerprint)}
          />
        </div>
      );
    }
  }

  const openEditor = (modeId: string) =>
    setSession({ modeId, draft: snapshot.modes, base: snapshot, isNew: false, saving: false, message: null });
  const addMode = () => {
    const mode = createHouseMode(snapshot.modes, t('houseModes.settings.newModeName'));
    setSession({ modeId: mode.id, draft: [...snapshot.modes, mode], base: snapshot, isNew: true, saving: false, message: null });
  };

  return (
    <div className="hm-page">
      <p className="hm-hint">{canEdit ? t('houseModes.settings.adminHint') : t('houseModes.settings.memberHint')}</p>
      <ul className="hm-list">
        {snapshot.modes.map((mode) => {
          const Icon = HOUSE_MODE_ICON_COMPONENTS[mode.icon];
          const isActive = activeModeId === mode.id;
          const content = (
            <>
              <span className="hm-row__icon" aria-hidden="true">
                <Icon size={18} strokeWidth={2} />
              </span>
              <span className="hm-row__text">
                <span className="hm-row__name">
                  {mode.name}
                  {isActive ? <span className="hm-badge">{t('houseModes.settings.active')}</span> : null}
                </span>
                <span className="hm-row__meta">{houseModeSummary(mode, t)}</span>
              </span>
            </>
          );
          if (canEdit) {
            return (
              <li key={mode.id}>
                <button
                  type="button"
                  className="hm-row hm-row--button"
                  aria-label={t('houseModes.settings.edit', { name: mode.name })}
                  onClick={() => openEditor(mode.id)}
                >
                  {content}
                  <ChevronRight size={16} aria-hidden="true" className="hm-row__chevron" />
                </button>
              </li>
            );
          }
          const triggers = describeHouseModeTriggers(mode, modeName, t);
          return (
            <li key={mode.id} className="hm-row hm-row--details">
              <div className="hm-row__head">{content}</div>
              {mode.actions.length > 0 ? (
                <ul className="hm-row__lines">
                  {mode.actions.map((action, index) => (
                    <li key={index}>{describeHouseModeAction(action, names, t)}</li>
                  ))}
                </ul>
              ) : null}
              {triggers.length > 0 ? (
                <ul className="hm-row__lines hm-row__lines--when" aria-label={t('houseModes.trigger.title')}>
                  {triggers.map((line) => <li key={line}>{line}</li>)}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {canEdit ? (
        <button
          type="button"
          className="ui-button hm-add-mode"
          disabled={snapshot.modes.length >= HOUSE_MODE_LIMITS.modesMax}
          onClick={addMode}
        >
          <Plus size={16} aria-hidden="true" />
          {t('houseModes.settings.addMode')}
        </button>
      ) : null}
      {canEdit && snapshot.modes.length >= HOUSE_MODE_LIMITS.modesMax ? (
        <p className="hm-hint">{t('houseModes.settings.limit', { count: HOUSE_MODE_LIMITS.modesMax })}</p>
      ) : null}
    </div>
  );
}

export default SettingsHouseModesSection;
