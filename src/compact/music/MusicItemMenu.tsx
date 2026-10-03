import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { CircleCheck, Circle, LibraryBig, ListEnd, ListPlus, ListStart, MoreHorizontal, Play, Sparkles, Star, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { canAddMusicToLibrary, type MusicPlayMode } from '../../services/musicProtocol';
import { useMusicActions } from './MusicActions';
import { canFavoriteMusicItem, episodeProgress, musicItemPlays, musicTitle, type MusicItem } from './musicModel';

// Room the menu needs below its button; with less it opens above.
const MENU_HEIGHT_PX = 320;
// What a radio of similar tracks can start from.
const RADIO_KINDS: readonly MusicItem['kind'][] = ['track', 'album', 'artist', 'playlist'];

type MenuEntry = { key: string; icon: LucideIcon; filled?: boolean; label: string; run: () => void };

type MusicItemMenuProps = {
  item: MusicItem;
  // A track of an album or a playlist: play that from this track on.
  onPlayFrom?: () => void;
};

/**
 * The "…" of an item: play it now, right after what plays, or at the end of
 * the queue, and mark it as a favourite. A track of an album or a playlist
 * also plays the rest from there, and an episode is marked played or not.
 * A menu button with the usual keys: arrows, Home and End move, Escape
 * closes and gives focus back.
 */
export function MusicItemMenu({ item, onPlayFrom }: MusicItemMenuProps) {
  const { t } = useI18n();
  const actions = useMusicActions();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<'below' | 'above'>('below');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const name = musicTitle(item);

  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    // Escape closes the menu only. A detail sheet around it closes on Escape
    // from a capturing listener on the document; this one, on the window,
    // runs first and keeps the key from reaching it.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || !menuRef.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onEscape, true);
    };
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
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Tab') setOpen(false);
  };

  const entries = menuEntries(item, onPlayFrom, actions, t);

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
          {entries.map(({ key, icon: Icon, filled, label, run }) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="cx-music-menu__item"
              onClick={() => {
                close();
                run();
              }}
            >
              <Icon size={16} fill={filled ? 'currentColor' : 'none'} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}

/** What the menu of this item offers, in order. */
function menuEntries(
  item: MusicItem,
  onPlayFrom: (() => void) | undefined,
  actions: ReturnType<typeof useMusicActions>,
  t: ReturnType<typeof useI18n>['t'],
): MenuEntry[] {
  const entries: MenuEntry[] = [];
  const play = (mode: MusicPlayMode) => () => void actions.play([item.uri], mode);
  if (musicItemPlays(item.kind)) {
    const episode = item.kind === 'podcast_episode';
    const started = episode && episodeProgress(item, actions.playedMark(item.uri)).state === 'started';
    if (onPlayFrom) entries.push({ key: 'from', icon: ListStart, label: t('music.action.playFrom'), run: onPlayFrom });
    entries.push({
      key: 'play',
      icon: Play,
      label: t(onPlayFrom ? 'music.action.playOnly' : started ? 'music.action.continue' : 'music.action.playNow'),
      run: play('play'),
    });
    entries.push({ key: 'next', icon: ListPlus, label: t('music.action.playNext'), run: play('next') });
    entries.push({ key: 'add', icon: ListEnd, label: t('music.action.addToQueue'), run: play('add') });
    // The item, then tracks like it, as a streaming service's own radio.
    if (RADIO_KINDS.includes(item.kind)) {
      entries.push({ key: 'radio', icon: Sparkles, label: t('music.action.startRadio'), run: () => void actions.playRadio(item.uri) });
    }
  }
  if (item.kind === 'podcast_episode') {
    const played = episodeProgress(item, actions.playedMark(item.uri)).state === 'played';
    entries.push({
      key: 'played',
      icon: played ? Circle : CircleCheck,
      label: t(played ? 'music.action.markUnplayed' : 'music.action.markPlayed'),
      run: () => actions.setPlayed(item.uri, !played),
    });
  } else if (canFavoriteMusicItem(item)) {
    const favorite = actions.isFavorite(item);
    entries.push({
      key: 'favorite',
      icon: Star,
      filled: favorite,
      label: t(favorite ? 'music.action.favoriteRemove' : 'music.action.favoriteAdd'),
      run: () => actions.toggleFavorite(item),
    });
  } else if (canAddMusicToLibrary(item.uri) && !actions.wasAddedToLibrary(item.uri)) {
    // A provider's item, from a catalogue search or inside one of its albums.
    entries.push({
      key: 'library',
      icon: LibraryBig,
      label: t('music.action.addToLibrary'),
      run: () => actions.addToLibrary({ uri: item.uri, name: item.name }),
    });
  }
  return entries;
}
