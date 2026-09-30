import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ListEnd, ListPlus, MoreHorizontal, Play, Star } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MusicPlayMode } from '../../services/musicProtocol';
import { useMusicActions } from './MusicActions';
import { canFavoriteMusicItem, musicTitle, type MusicItem } from './musicModel';

// Room the menu needs below its button; with less it opens above.
const MENU_HEIGHT_PX = 240;

/**
 * The "…" of an item: play it now, right after what plays, or at the end of
 * the queue, and mark it as a favourite. A menu button with the usual keys:
 * arrows, Home and End move, Escape closes and gives focus back.
 */
export function MusicItemMenu({ item }: { item: MusicItem }) {
  const { t } = useI18n();
  const actions = useMusicActions();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<'below' | 'above'>('below');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const name = musicTitle(item);
  const favorite = actions.isFavorite(item);

  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const toggle = () => {
    if (!open) {
      const bottom = buttonRef.current?.getBoundingClientRect().bottom ?? 0;
      setPlacement(bottom + MENU_HEIGHT_PX > window.innerHeight && bottom > MENU_HEIGHT_PX ? 'above' : 'below');
    }
    setOpen((current) => !current);
  };
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const run = (mode: MusicPlayMode) => {
    close();
    void actions.play([item.uri], mode);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Tab') setOpen(false);
  };

  return (
    <span className="cx-music-menu">
      <button
        ref={buttonRef}
        type="button"
        className="cx-music-menu__button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t('music.action.more', { name })}
        title={t('music.action.more', { name })}
        onClick={toggle}
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={name}
          className="cx-music-menu__list"
          data-placement={placement}
          onKeyDown={onKeyDown}
        >
          <button type="button" role="menuitem" tabIndex={-1} className="cx-music-menu__item" onClick={() => run('play')}>
            <Play size={16} aria-hidden="true" />
            {t('music.action.playNow')}
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className="cx-music-menu__item" onClick={() => run('next')}>
            <ListPlus size={16} aria-hidden="true" />
            {t('music.action.playNext')}
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className="cx-music-menu__item" onClick={() => run('add')}>
            <ListEnd size={16} aria-hidden="true" />
            {t('music.action.addToQueue')}
          </button>
          {canFavoriteMusicItem(item) ? (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="cx-music-menu__item"
              onClick={() => {
                close();
                actions.toggleFavorite(item);
              }}
            >
              <Star size={16} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
              {favorite ? t('music.action.favoriteRemove') : t('music.action.favoriteAdd')}
            </button>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
