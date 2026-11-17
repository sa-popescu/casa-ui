import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { ConfirmBar } from '../appliances/applianceControls';
import type { useApplianceSettings } from '../appliances/useApplianceSettings';
import { useProfileText } from '../appliances/useProfileText';
import { BUILT_IN_PROFILES } from '../profiles/builtIn';
import { GENERIC_PROFILE_ID, type ApplianceProfile } from '../profiles/profileTypes';
import { useHaApi } from '../../shell/HaApiContext';
import { replacedDatesOf } from '../consumables/consumableModel';
import { forgetRemovedConsumables } from '../consumables/forgetRemoved';
import { ActionsSection } from './ActionsSection';
import { ConsumablesSection } from './ConsumablesSection';
import { CardSection } from './CardSection';
import {
  builtInProfile,
  canonical,
  draftOf,
  draftProblems,
  duplicateProfile,
  isSectionModified,
  isStaleOverride,
  newProfileId,
  profileKind,
  profilesWithDraft,
  resetSection,
  sameStored,
  storedOf,
  EDITOR_SECTIONS,
  type EditorSection,
} from './editorModel';
import { SectionCard } from './editorParts';
import { IdentitySection } from './IdentitySection';
import { MatchList } from './MatchList';
import { PageSection } from './PageSection';
import { RecognitionSection } from './RecognitionSection';
import { SaveBar } from './SaveBar';
import { SlotsSection } from './SlotsSection';
import { useDraftHistory } from './useDraftHistory';
import { useDraftHouse, type HouseInput } from './useDraftHouse';

/**
 * Dispozitive › Aparate › Tipuri › one profile: its name and icon, how it
 * recognises its appliances (with the devices of the house it matches, as
 * you type), the parts of the appliance, its card and its page with a
 * preview on a real device. Nothing reaches the house until Save; a built-in
 * profile keeps only the parts changed here and can go back to the original,
 * part by part or whole.
 */

export const NEW_PROFILE = 'new';

type Props = {
  profileId: string;
  // For a new profile: the one it starts as a copy of.
  copyOf?: string;
  house: HouseInput;
  store: ReturnType<typeof useApplianceSettings>;
  onBack: () => void;
  onOpen: (profileId: string) => void;
};

type Asking = 'leave' | 'reset' | 'delete' | 'conflict' | null;

const json = canonical;

export function ProfileEditorPage({ profileId, copyOf, house, store, onBack, onOpen }: Props) {
  const { t, locale } = useI18n();
  const text = useProfileText();
  const stored = store.settings.profiles;
  const isNew = profileId === NEW_PROFILE;
  // The draft with its steps, for Undo and Redo; `resetDraft` is for what is not an edit.
  const { draft, reset: resetDraft, edit: editDraft, undo, redo, canUndo, canRedo } = useDraftHistory<ApplianceProfile>();
  const [missing, setMissing] = useState(false);
  const [previewChoice, setPreviewChoice] = useState('');
  const [asking, setAsking] = useState<Asking>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [saving, setSaving] = useState(false);
  // What was stored for this profile when the draft was last in step with it.
  const baseRef = useRef<string | null>(null);
  const problemsRef = useRef<HTMLDivElement>(null);

  const id = draft?.id ?? profileId;
  const storedJson = json(stored[id]);
  const storedEntry = stored[id] && !('disabled' in stored[id]) ? stored[id] : undefined;
  const dirty = draft !== null && (isNew || !sameStored(storedOf(draft), storedEntry));

  // The draft starts from what is stored, and follows it while untouched.
  useEffect(() => {
    if (!store.loaded) return;
    if (draft && (dirty || baseRef.current === storedJson)) return;
    if (isNew) {
      if (draft) return;
      const source = draftOf(copyOf ?? GENERIC_PROFILE_ID, stored) ?? builtInProfile(GENERIC_PROFILE_ID)!;
      const name = t('equipment.types.copyName', { name: text(source.name) });
      const taken = new Set([...Object.keys(stored), ...BUILT_IN_PROFILES.map((profile) => profile.id), NEW_PROFILE]);
      resetDraft(duplicateProfile(source, newProfileId(name, taken), name, locale, text));
      return;
    }
    const next = draftOf(profileId, stored);
    setMissing(!next);
    resetDraft(next ?? null);
    baseRef.current = storedJson;
  }, [copyOf, dirty, draft, isNew, locale, profileId, resetDraft, store.loaded, stored, storedJson, t, text]);

  const draftHouse = useDraftHouse(house, store.settings, draft, previewChoice);
  const callApi = useHaApi()?.callApi;
  // When the consumables were last replaced, from the integration's sensor.
  const consumableDates = useMemo(() => replacedDatesOf(house.entities, house.states), [house.entities, house.states]);

  if (!store.loaded) return <p className="cx-eq-muted" role="status">{t('devices.list.loading')}</p>;
  if (missing || !draft) {
    return (
      <div className="cx-page cx-equipment cx-eq-detail">
        <button type="button" className="cx-eq-back" onClick={onBack}>
          <ChevronLeft size={18} aria-hidden="true" />
          {t('equipment.types.title')}
        </button>
        <p className="cx-eq-muted">{missing ? t('equipment.types.notFound') : t('devices.list.loading')}</p>
      </div>
    );
  }

  const kind = isNew ? 'custom' : profileKind(draft.id, stored);
  const builtIn = Boolean(builtInProfile(draft.id));
  const problems = draftProblems(draft);
  const change = (patch: Partial<ApplianceProfile>) => {
    const next: Record<string, unknown> = { ...draft, ...patch };
    Object.keys(patch).forEach((field) => next[field] === undefined && delete next[field]);
    editDraft(next as ApplianceProfile);
  };
  const profileName = (profile: string) => {
    if (profile === draft.id) return text(draft.name);
    const other = draftOf(profile, stored);
    return other ? text(other.name) : profile;
  };

  const save = async (force = false) => {
    if (problems.length > 0) {
      setShowProblems(true);
      requestAnimationFrame(() => problemsRef.current?.focus());
      return;
    }
    setSaving(true);
    const base = baseRef.current;
    // Consumables the save removes: their dates are dropped once it is saved.
    const kept = new Set((draft.consumables ?? []).map((consumable) => consumable.id));
    const removed = new Set((draftOf(draft.id, stored)?.consumables ?? []).map((consumable) => consumable.id).filter((id) => !kept.has(id)));
    const result = await store.save(
      (current) => ({ ...current, profiles: profilesWithDraft(current.profiles, draft) }),
      force || isNew ? undefined : (latest) => json(latest.profiles[draft.id]) === base,
    );
    setSaving(false);
    setShowProblems(false);
    if (result === 'conflict') setAsking('conflict');
    else if (result === 'saved') {
      setAsking(null);
      baseRef.current = json(storedOf(draft));
      void forgetRemovedConsumables(callApi, consumableDates, removed);
      if (isNew) onOpen(draft.id);
    }
  };
  const discard = () => {
    setAsking(null);
    setShowProblems(false);
    if (isNew) return onBack();
    baseRef.current = null;
    resetDraft(null);
  };
  const remove = async (entry: { disabled: true } | undefined) => {
    const result = await store.save((current) => {
      const { [draft.id]: _removed, ...rest } = current.profiles;
      return { ...current, profiles: entry ? { ...rest, [draft.id]: entry } : rest };
    });
    if (result !== 'saved') return;
    // A kind of its own deleted takes its consumables' dates with it.
    if (!entry && !builtIn) void forgetRemovedConsumables(callApi, consumableDates, new Set((draft.consumables ?? []).map((consumable) => consumable.id)));
    onBack();
  };
  const section = (name: EditorSection) => ({
    modified: builtIn && isSectionModified(draft, name),
    onReset: () => editDraft(resetSection(draft, name)),
  });
  const readOnly = store.readOnly;

  return (
    <div className="cx-page cx-equipment cx-eq-detail cx-pe" data-testid="profile-editor">
      <header className="cx-eq-detail__header">
        <button type="button" className="cx-eq-back" onClick={() => (dirty ? setAsking('leave') : onBack())}>
          <ChevronLeft size={18} aria-hidden="true" />
          {t('equipment.types.title')}
        </button>
        <div className="cx-eq-detail__titles">
          <h1 className="cx-eq-detail__title">{text(draft.name) || t('equipment.types.unnamed')}</h1>
          <span className="cx-eq-muted">{t(`equipment.types.kind.${kind}` as TranslationKey)}</span>
        </div>
        <div className="cx-eq-buttons">
          {!isNew && builtIn && kind !== 'disabled' ? (
            <button type="button" className="ui-button" disabled={readOnly} onClick={() => void remove({ disabled: true })}>{t('equipment.types.disable')}</button>
          ) : null}
          {kind === 'disabled' ? (
            <button type="button" className="ui-button" disabled={readOnly} onClick={() => void remove(undefined)}>{t('equipment.types.enable')}</button>
          ) : null}
          {kind === 'modified' ? (
            <button type="button" className="ui-button" disabled={readOnly} onClick={() => setAsking('reset')}>{t('equipment.types.resetAll')}</button>
          ) : null}
          {!isNew && !builtIn ? (
            <button type="button" className="ui-button" disabled={readOnly} onClick={() => setAsking('delete')}>{t('equipment.types.delete')}</button>
          ) : null}
        </div>
      </header>

      {readOnly ? <p className="cx-eq-warning" role="status">{t('equipment.types.newerDocument')}</p> : null}
      {kind === 'disabled' ? <p className="cx-eq-warning" role="status">{t('equipment.types.disabledHint')}</p> : null}
      {!isNew && isStaleOverride(draft.id, stored[draft.id]) ? (
        <div className="cx-eq-confirm" role="status">
          <span>
            {t('equipment.types.stale', {
              parts: (Object.keys(EDITOR_SECTIONS) as EditorSection[])
                .filter((name) => isSectionModified(draft, name))
                .map((name) => t(`equipment.types.${name}.title` as TranslationKey))
                .join(', '),
            })}
          </span>
          <button type="button" className="ui-button" disabled={readOnly || saving} onClick={() => void save()}>{t('equipment.types.staleKeep')}</button>
        </div>
      ) : null}
      {isNew ? <p className="cx-pe-hint">{t('equipment.types.copyHint')}</p> : null}
      {asking === 'leave' ? (
        <ConfirmBar text={t('equipment.types.leaveConfirm')} confirmLabel={t('equipment.types.discard')} onConfirm={onBack} onCancel={() => setAsking(null)} />
      ) : null}
      {asking === 'reset' ? (
        <ConfirmBar text={t('equipment.types.resetAllConfirm', { name: text(draft.name) })} confirmLabel={t('equipment.types.resetAll')} onConfirm={() => void remove(undefined)} onCancel={() => setAsking(null)} />
      ) : null}
      {asking === 'delete' ? (
        <ConfirmBar text={t('equipment.types.deleteConfirm', { name: text(draft.name) })} confirmLabel={t('equipment.types.delete')} onConfirm={() => void remove(undefined)} onCancel={() => setAsking(null)} />
      ) : null}
      {asking === 'conflict' ? (
        <div className="cx-eq-confirm" role="alert">
          <span>{t('equipment.types.conflict')}</span>
          <button type="button" className="ui-button" onClick={() => setAsking(null)}>{t('equipment.types.conflictKeepEditing')}</button>
          <button type="button" className="ui-button" onClick={() => void save(true)}>{t('equipment.types.conflictMine')}</button>
          <button type="button" className="ui-button" onClick={discard}>{t('equipment.types.conflictTheirs')}</button>
        </div>
      ) : null}

      <SectionCard title={t('equipment.types.identity.title')} {...section('identity')}>
        <IdentitySection draft={draft} onChange={change} />
      </SectionCard>

      <SectionCard title={t('equipment.types.recognition.title')} hint={t('equipment.types.recognition.hint')} {...section('recognition')}>
        {draft.match ? (
          <div className="cx-eq-columns">
            <div className="cx-eq-column">
              <RecognitionSection match={draft.match} options={draftHouse.options} onChange={(match) => change({ match })} />
            </div>
            <div className="cx-eq-column">
              <h3 className="cx-pe-subtitle">{t('equipment.types.matches.title')}</h3>
              {draftHouse.compiledDraft ? (
                <MatchList devices={draftHouse.candidates} profile={draftHouse.compiledDraft} winners={draftHouse.winners} profileName={profileName} />
              ) : null}
            </div>
          </div>
        ) : (
          <p className="cx-pe-hint">{t('equipment.types.matches.generic')}</p>
        )}
      </SectionCard>

      <SectionCard title={t('equipment.types.slots.title')} hint={t('equipment.types.slots.hint')} {...section('slots')}>
        <SlotsSection draft={draft} options={draftHouse.options} preview={draftHouse.preview} onChange={(slots) => change({ slots })} />
      </SectionCard>

      <SectionCard title={t('equipment.types.card.title')} {...section('card')}>
        <CardSection draft={draft} previews={draftHouse.members} states={house.states} onChange={change} />
      </SectionCard>

      <SectionCard title={t('equipment.types.page.title')} hint={t('equipment.types.page.hint')} {...section('page')}>
        <PageSection
          draft={draft}
          devices={draftHouse.candidates}
          states={house.states}
          previewId={draftHouse.previewId}
          preview={draftHouse.preview}
          onPreview={setPreviewChoice}
          onChange={change}
        />
      </SectionCard>

      <SectionCard title={t('equipment.types.actions.title')} hint={t('equipment.types.actions.hint')} {...section('actions')}>
        <ActionsSection draft={draft} preview={draftHouse.preview} states={house.states} onChange={change} />
      </SectionCard>

      <SectionCard title={t('equipment.types.consumables.title')} hint={t('equipment.types.consumables.hint')} {...section('consumables')}>
        <ConsumablesSection draft={draft} preview={draftHouse.preview} states={house.states} dates={consumableDates} onChange={change} />
      </SectionCard>

      <SaveBar
        dirty={dirty}
        saving={saving}
        disabled={readOnly}
        failed={store.saveFailed}
        problems={showProblems ? problems : []}
        problemsRef={problemsRef}
        moves={dirty ? draftHouse.moves : []}
        onUndo={canUndo ? undo : undefined}
        onRedo={canRedo ? redo : undefined}
        profileName={profileName}
        onSave={() => void save()}
        onDiscard={discard}
      />
    </div>
  );
}
