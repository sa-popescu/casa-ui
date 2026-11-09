// The form of a floor, new or edited: its name, voice aliases and level, with
// room below the buttons for what an edited floor adds (reorder, delete).
import React from 'react';
import { Save, X } from 'lucide-react';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import { ROOM_FORM_INPUT_CLASS } from '../roomFormClasses';
import type { FloorDraft } from '../roomFormsModel';

export function FloorForm({
  draft,
  onChange,
  onSubmit,
  onCancel,
  busy,
  submitLabel,
  error,
  extraActions,
  title,
}: {
  draft: FloorDraft;
  onChange: (next: FloorDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
  submitLabel: string;
  error?: string | null;
  extraActions?: React.ReactNode;
  title: string;
}) {
  const rt = useRoomsTranslations();
  return (
    <form
      className="cx-rooms-form"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="cx-rooms-field">
        {rt('floorName')}
        <input
          value={draft.name}
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
          className={ROOM_FORM_INPUT_CLASS}
          placeholder={rt('floorExample')}
          autoFocus
        />
      </label>
      <div className="cx-rooms-fields">
        <label className="cx-rooms-field">
          {rt('voiceAliases')}
          <input
            value={draft.aliases}
            onChange={(event) => onChange({ ...draft, aliases: event.target.value })}
            className={ROOM_FORM_INPUT_CLASS}
          />
        </label>
        <label className="cx-rooms-field">
          {rt('floorLevelLabel')}
          <input
            value={draft.level}
            inputMode="numeric"
            onChange={(event) => onChange({ ...draft, level: event.target.value })}
            className={ROOM_FORM_INPUT_CLASS}
            placeholder={rt('floorLevel')}
          />
        </label>
      </div>
      {error ? <p className="cx-rooms-error" role="alert">{error}</p> : null}
      <div className="cx-rooms-actions">
        <button type="submit" className="cx-primary-button" disabled={busy}>
          <Save size={16} aria-hidden="true" />
          {submitLabel}
        </button>
        <button type="button" className="cx-header-button" onClick={onCancel} disabled={busy}>
          <X size={16} aria-hidden="true" />
          {rt('cancel')}
        </button>
      </div>
      {extraActions}
    </form>
  );
}
