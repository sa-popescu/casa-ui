// Edit mode: the list of hidden cards at the end of Home.
import { Eye } from 'lucide-react';
import { SectionHeader } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CompactHomeEditing } from '../compactHomeTypes';
import type { HomeTile } from '../homeViewModel';

// Edit mode only: the cards the owner hid, each with a way back.
export function HiddenGroup({ tiles, editing }: { tiles: HomeTile[]; editing: CompactHomeEditing }) {
  const { t } = useI18n();
  return (
    <section className="cx-home-group" aria-labelledby="cx-group-hidden">
      <SectionHeader id="cx-group-hidden" title={t('compact.edit.hiddenTitle')} meta={String(tiles.length)} />
      <ul className="cx-edit-list">
        {tiles.map(({ widget, presentation }) => {
          const Icon = presentation.icon;
          return (
            <li key={widget.id} className="cx-edit-row">
              <span className="cx-edit-row__icon" aria-hidden="true">
                <Icon size={16} strokeWidth={2} />
              </span>
              <span className="cx-edit-row__name">{presentation.name}</span>
              <span className="cx-edit-row__controls">
                <button
                  type="button"
                  className="cx-edit-button"
                  onClick={() => editing.onUpdateWidget(widget.id, (current) => ({ ...current, compactHidden: false }))}
                  aria-label={t('compact.edit.show', { name: presentation.name })}
                >
                  <Eye size={16} aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
