import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, Plus, Trash2 } from 'lucide-react';
import SettingsConfirmDialog from '../SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import type { HaArea } from '../../../services/haAreas';
import {
  HOUSE_MODE_ACTION_KINDS,
  HOUSE_MODE_ICONS,
  HOUSE_MODE_LIMITS,
  defaultHouseModeAction,
  foldHouseModeName,
  stripHouseModeNameControls,
  type HouseMode,
  type HouseModeAction,
  type HouseModeIcon,
} from '../../../services/houseModes';
import { HOUSE_MODE_ICON_COMPONENTS, HOUSE_MODE_ICON_LABEL_KEYS } from '../../../compact/modes/modeIcons';
import { HOUSE_MODE_KIND_ICONS, HouseModeActionEditor, type EntityOptionsByDomain } from './HouseModeActionEditor';
import { HouseModeTriggersEditor } from './HouseModeTriggersEditor';
import { moveItem } from './houseModesEditorModel';
import { HOUSE_MODE_KIND_LABEL_KEYS } from './houseModeText';

function IconChoice({ value, onChange }: { value: HouseModeIcon; onChange: (icon: HouseModeIcon) => void }) {
  const { t } = useI18n();
  const labelId = useId();
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  // A radio group: the arrow keys move the choice, only the chosen icon is a tab stop.
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + HOUSE_MODE_ICONS.length) % HOUSE_MODE_ICONS.length;
    const nextIcon = HOUSE_MODE_ICONS[next];
    if (!nextIcon) return;
    onChange(nextIcon);
    buttonsRef.current[next]?.focus();
  };
  return (
    <div className="hm-field">
      <span id={labelId} className="hm-label">{t('houseModes.field.icon')}</span>
      <div className="hm-icons" role="radiogroup" aria-labelledby={labelId}>
        {HOUSE_MODE_ICONS.map((icon, index) => {
          const Icon = HOUSE_MODE_ICON_COMPONENTS[icon];
          const checked = icon === value;
          return (
            <button
              key={icon}
              ref={(element) => {
                buttonsRef.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={t(HOUSE_MODE_ICON_LABEL_KEYS[icon])}
              tabIndex={checked ? 0 : -1}
              className="hm-icon-choice"
              onClick={() => onChange(icon)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              <Icon size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export type HouseModeEditorProps = {
  mode: HouseMode;
  modes: readonly HouseMode[];
  areas: readonly HaArea[];
  entityOptions: EntityOptionsByDomain;
  hasPersons: boolean;
  isNew: boolean;
  isDirty: boolean;
  isSaving: boolean;
  canDelete: boolean;
  canSave: boolean;
  statusMessage: string | null;
  statusTone: 'info' | 'error';
  onChange: (mode: HouseMode) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
};

/** One mode, edited in place: name, icon, actions in order, triggers. */
export function HouseModeEditor(props: HouseModeEditorProps) {
  const { t } = useI18n();
  const { mode, modes, onChange } = props;
  const nameId = useId();
  const actionsId = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const nameTaken = modes.some(
    (other) => other.id !== mode.id && foldHouseModeName(other.name) === foldHouseModeName(mode.name) && mode.name.trim() !== '',
  );
  const nameEmpty = mode.name.trim() === '';
  const setActions = (actions: HouseModeAction[]) => onChange({ ...mode, actions });
  const leave = () => (props.isDirty ? setConfirmDiscard(true) : props.onCancel());

  return (
    <div className="hm-editor">
      <div className="hm-editor__top">
        <button type="button" className="ui-button ui-button-ghost hm-back" onClick={leave}>
          <ChevronLeft size={16} aria-hidden="true" />
          {t('houseModes.editor.back')}
        </button>
      </div>

      <section className="hm-section" aria-labelledby={nameId}>
        <div className="hm-card">
          <div className="hm-field">
            <label htmlFor={nameId} className="hm-label">{t('houseModes.field.name')}</label>
            <input
              id={nameId}
              className="ui-control hm-input"
              value={mode.name}
              maxLength={HOUSE_MODE_LIMITS.name}
              autoComplete="off"
              aria-invalid={nameTaken || nameEmpty || undefined}
              aria-describedby={nameTaken || nameEmpty ? `${nameId}-issue` : undefined}
              onChange={(event) => onChange({ ...mode, name: stripHouseModeNameControls(event.target.value) })}
              onBlur={() => onChange({ ...mode, name: mode.name.trim() })}
            />
            {nameTaken || nameEmpty ? (
              <p id={`${nameId}-issue`} className="hm-hint hm-hint--warning">
                {t(nameEmpty ? 'houseModes.issue.nameEmpty' : 'houseModes.issue.nameTaken')}
              </p>
            ) : null}
          </div>
          <IconChoice value={mode.icon} onChange={(icon) => onChange({ ...mode, icon })} />
        </div>
      </section>

      <section className="hm-section" aria-labelledby={actionsId}>
        <h3 id={actionsId} className="hm-section__title">{t('houseModes.editor.actions')}</h3>
        <p className="hm-hint">{t('houseModes.editor.actionsHint')}</p>
        {mode.actions.length > 0 ? (
          <ol className="hm-actions">
            {mode.actions.map((action, index) => (
              <HouseModeActionEditor
                // Actions have no id of their own; the position is theirs while listed.
                key={`${index}-${action.kind}`}
                action={action}
                index={index}
                count={mode.actions.length}
                areas={props.areas}
                entityOptions={props.entityOptions}
                onChange={(next) => setActions(mode.actions.map((entry, position) => (position === index ? next : entry)))}
                onMove={(delta) => setActions(moveItem(mode.actions, index, delta))}
                onRemove={() => setActions(mode.actions.filter((_, position) => position !== index))}
              />
            ))}
          </ol>
        ) : (
          <p className="hm-empty">{t('houseModes.editor.noActions')}</p>
        )}
        {mode.actions.length < HOUSE_MODE_LIMITS.actions ? (
          <div className="hm-add" role="group" aria-label={t('houseModes.editor.addAction')}>
            <span className="hm-label">{t('houseModes.editor.addAction')}</span>
            <div className="hm-add__kinds">
              {HOUSE_MODE_ACTION_KINDS.map((kind) => {
                const Icon = HOUSE_MODE_KIND_ICONS[kind];
                return (
                  <button
                    key={kind}
                    type="button"
                    className="ui-button hm-add__kind"
                    onClick={() => setActions([...mode.actions, defaultHouseModeAction(kind)])}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <Icon size={16} aria-hidden="true" />
                    {t(HOUSE_MODE_KIND_LABEL_KEYS[kind])}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>

      <HouseModeTriggersEditor
        mode={mode}
        modes={modes}
        hasPersons={props.hasPersons}
        onChange={(triggers) => onChange({ ...mode, triggers })}
      />

      {props.isNew ? null : (
        <section className="hm-section">
          <button
            type="button"
            className="ui-button ui-button-danger"
            disabled={!props.canDelete || props.isSaving}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={16} aria-hidden="true" />
            {t('houseModes.editor.delete')}
          </button>
          {props.canDelete ? null : <p className="hm-hint">{t('houseModes.editor.deleteLast')}</p>}
        </section>
      )}

      <div className="hm-savebar ui-panel" role="region" aria-label={t('houseModes.editor.saveRegion')}>
        <p className="hm-savebar__status" role="status" data-tone={props.statusTone}>
          {props.statusMessage ?? (props.isDirty ? t('houseModes.editor.unsaved') : '')}
        </p>
        <div className="hm-savebar__actions">
          <button type="button" className="ui-button" onClick={leave} disabled={props.isSaving}>
            {t('houseModes.editor.cancel')}
          </button>
          <button
            type="button"
            className="ui-button ui-button-primary"
            onClick={props.onSave}
            disabled={!props.canSave || props.isSaving || !props.isDirty}
          >
            {props.isSaving ? t('houseModes.editor.saving') : t('houseModes.editor.save')}
          </button>
        </div>
      </div>

      <SettingsConfirmDialog
        isOpen={confirmDelete}
        tone="danger"
        title={t('houseModes.editor.deleteTitle', { name: mode.name })}
        description={t('houseModes.editor.deleteDescription')}
        confirmLabel={t('houseModes.editor.deleteConfirm')}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          props.onDelete();
        }}
      />
      <SettingsConfirmDialog
        isOpen={confirmDiscard}
        tone="danger"
        title={t('houseModes.editor.discardTitle')}
        description={t('houseModes.editor.discardDescription')}
        confirmLabel={t('houseModes.editor.discardConfirm')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          props.onCancel();
        }}
      />
    </div>
  );
}
