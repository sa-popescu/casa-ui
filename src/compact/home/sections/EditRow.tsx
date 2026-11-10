// Edit mode: one card of a room as a row, with its controls (move, pin, wide,
// settings, hide).
import { ArrowDown, ArrowUp, EyeOff, Settings2, Star } from 'lucide-react';
import { Switch } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CompactHomeEditing } from '../compactHomeTypes';
import type { HomeTile } from '../homeViewModel';

export function EditRow({
  tile,
  index,
  count,
  siblings,
  editing,
}: {
  tile: HomeTile;
  index: number;
  count: number;
  siblings: HomeTile[];
  editing: CompactHomeEditing;
}) {
  const { t } = useI18n();
  const { widget, presentation } = tile;
  const Icon = presentation.icon;

  const swapWith = (other: HomeTile | undefined) => {
    if (!other) return;
    const own = widget.layout;
    const theirs = other.widget.layout;
    editing.onUpdateWidget(widget.id, (current) => ({ ...current, layout: { ...current.layout, x: theirs.x, y: theirs.y } }));
    editing.onUpdateWidget(other.widget.id, (current) => ({ ...current, layout: { ...current.layout, x: own.x, y: own.y } }));
  };

  return (
    <li className="cx-edit-row">
      <span className="cx-edit-row__icon" aria-hidden="true">
        <Icon size={16} strokeWidth={2} />
      </span>
      <span className="cx-edit-row__name">{presentation.name}</span>
      <span className="cx-edit-row__controls">
        <button
          type="button"
          className="cx-edit-button"
          disabled={index === 0}
          onClick={() => swapWith(siblings[index - 1])}
          aria-label={t('compact.edit.moveUp', { name: presentation.name })}
        >
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="cx-edit-button"
          disabled={index === count - 1}
          onClick={() => swapWith(siblings[index + 1])}
          aria-label={t('compact.edit.moveDown', { name: presentation.name })}
        >
          <ArrowDown size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="cx-edit-button"
          aria-pressed={Boolean(widget.isFavorite)}
          onClick={() => editing.onUpdateWidget(widget.id, (current) => ({ ...current, isFavorite: !current.isFavorite }))}
          aria-label={t(widget.isFavorite ? 'compact.edit.unpin' : 'compact.edit.pin', { name: presentation.name })}
        >
          <Star size={16} aria-hidden="true" fill={widget.isFavorite ? 'currentColor' : 'none'} />
        </button>
        <label className="cx-edit-wide">
          <span className="cx-edit-wide__text">{t('compact.edit.wide')}</span>
          <Switch
            checked={tile.wide}
            onChange={(checked) => editing.onUpdateWidget(widget.id, (current) => ({ ...current, compactWide: checked }))}
            label={t('compact.edit.wideFor', { name: presentation.name })}
          />
        </label>
        {editing.onConfigureWidget ? (
          <button
            type="button"
            className="cx-edit-button"
            onClick={() => editing.onConfigureWidget?.(widget.id)}
            aria-label={t('compact.edit.configure', { name: presentation.name })}
          >
            <Settings2 size={16} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="cx-edit-button"
          onClick={() => editing.onUpdateWidget(widget.id, (current) => ({ ...current, compactHidden: true }))}
          aria-label={t('compact.edit.hide', { name: presentation.name })}
        >
          <EyeOff size={16} aria-hidden="true" />
        </button>
      </span>
    </li>
  );
}
