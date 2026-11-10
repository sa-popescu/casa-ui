// The buttons in Home's header on a tablet or a desktop: the search with its
// shortcut and the way into edit mode.
import type { RefObject } from 'react';
import { PencilLine, Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { LongPressButton } from '../../tablet/LongPressButton';
import type { CompactHomeEditing } from '../compactHomeTypes';

type HomeDeskActionsProps = {
  editing: CompactHomeEditing;
  // On a wall tablet, editing starts only after a long press (or from Settings).
  wallTabletActive: boolean;
  searchButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenSearch: () => void;
};

export function HomeDeskActions({ editing, wallTabletActive, searchButtonRef, onOpenSearch }: HomeDeskActionsProps) {
  const { t } = useI18n();
  return (
    <>
      <button ref={searchButtonRef} type="button" className="cx-search-button" onClick={onOpenSearch} aria-keyshortcuts="Control+K" aria-haspopup="dialog">
        <Search size={16} aria-hidden="true" />
        <span className="cx-search-button__text">{t('compact.search.open')}</span>
        <kbd>Ctrl K</kbd>
      </button>
      {editing.canEdit && !editing.isEditing ? (
        wallTabletActive ? (
          <LongPressButton onConfirm={editing.onEnter} hint={t('wallTablet.edit.holdHint')}>
            <PencilLine size={15} aria-hidden="true" />
            <span>{t('compact.edit.enter')}</span>
          </LongPressButton>
        ) : (
          <button type="button" className="cx-header-button" onClick={editing.onEnter}>
            <PencilLine size={15} aria-hidden="true" />
            {t('compact.edit.enter')}
          </button>
        )
      ) : null}
    </>
  );
}
