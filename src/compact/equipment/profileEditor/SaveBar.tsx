import type { RefObject } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import type { DraftProblem, ProfileMove } from './editorModel';

/**
 * The bar at the bottom of the profile editor: whether there are unsaved
 * changes, what saving would change in the house (which devices move to
 * another profile), what has to be fixed first, and Save and Discard.
 * Save is never greyed out for a mistake: pressing it says what is wrong.
 */

type Props = {
  dirty: boolean;
  saving: boolean;
  disabled: boolean;
  failed: boolean;
  problems: readonly DraftProblem[];
  problemsRef: RefObject<HTMLDivElement | null>;
  moves: readonly ProfileMove[];
  profileName: (id: string) => string;
  onSave: () => void;
  onDiscard: () => void;
};

export function SaveBar({ dirty, saving, disabled, failed, problems, problemsRef, moves, profileName, onSave, onDiscard }: Props) {
  const { t } = useI18n();
  const place = (profile: string | null) => (profile ? profileName(profile) : t('equipment.types.moves.none'));
  return (
    <div className="cx-pe-savebar">
      {problems.length > 0 ? (
        <div className="cx-eq-error" role="alert" tabIndex={-1} ref={problemsRef}>
          <strong>{t('equipment.types.problems.title')}</strong>
          <ul>
            {problems.map((problem) => (
              <li key={problem}>{t(`equipment.types.problems.${problem}` as TranslationKey)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {moves.length > 0 ? (
        <div className="cx-pe-moves" role="status">
          <strong>{t('equipment.types.moves.title', { count: moves.length })}</strong>
          <ul>
            {moves.slice(0, 6).map((move) => (
              <li key={move.deviceId}>{t('equipment.types.moves.one', { name: move.name, from: place(move.from), to: place(move.to) })}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {failed ? <p className="cx-eq-error" role="alert">{t('equipment.appliances.saveFailed')}</p> : null}
      <div className="cx-pe-savebar__row">
        <span className="cx-pe-savebar__state" role="status">{t(dirty ? 'equipment.types.unsaved' : 'equipment.types.saved')}</span>
        <button type="button" className="ui-button" disabled={!dirty || saving} onClick={onDiscard}>{t('equipment.types.discard')}</button>
        <button type="button" className="cx-eq-primary" disabled={disabled || saving || !dirty} onClick={onSave}>
          {t(saving ? 'equipment.types.saving' : 'equipment.save')}
        </button>
      </div>
    </div>
  );
}
