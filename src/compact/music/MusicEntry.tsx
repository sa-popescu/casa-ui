import { Star } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { useMusicActions } from './MusicActions';
import { MusicArtwork } from './MusicArtwork';
import { MusicItemMenu } from './MusicItemMenu';
import { formatMusicDuration, musicItemOpens, musicSubtitle, musicTitle, type MusicItem } from './musicModel';

type MusicEntryProps = {
  item: MusicItem;
  // An artist, an album or a playlist opens its page; anything else plays.
  onOpen: (item: MusicItem) => void;
  // A numbered song of an album.
  position?: number;
};

/**
 * One item of the library: a card with its cover in a grid (tablets and
 * desktops), a row on phones and in song lists (music.css decides). The main
 * button opens an artist, album or playlist and plays a song or a station
 * now; the "…" beside it has the other ways to play and the favourite.
 */
export function MusicEntry({ item, onOpen, position }: MusicEntryProps) {
  const { t } = useI18n();
  const actions = useMusicActions();
  const name = musicTitle(item);
  const subtitle = musicSubtitle(item);
  const duration = formatMusicDuration(item.duration);
  const favorite = actions.isFavorite(item);
  const opens = musicItemOpens(item.kind);
  const label = [
    opens ? t('music.action.open', { name }) : t('music.action.play', { name }),
    subtitle,
    favorite ? t('music.favorite.marker') : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <li className="cx-music-entry" data-kind={item.kind}>
      <button
        type="button"
        className="cx-music-entry__main"
        aria-label={label}
        onClick={() => (opens ? onOpen(item) : void actions.play([item.uri], 'play'))}
      >
        {position !== undefined ? (
          <span className="cx-music-entry__position" aria-hidden="true">
            {position}
          </span>
        ) : (
          <MusicArtwork name={item.name} image={item.image} kind={item.kind} />
        )}
        <span className="cx-music-entry__text" aria-hidden="true">
          <span className="cx-music-entry__name">{name}</span>
          {subtitle ? <span className="cx-music-entry__subtitle">{subtitle}</span> : null}
        </span>
        {favorite ? <Star className="cx-music-entry__favorite" size={14} fill="currentColor" aria-hidden="true" /> : null}
        {duration ? (
          <span className="cx-music-entry__duration" aria-hidden="true">
            {duration}
          </span>
        ) : null}
      </button>
      <MusicItemMenu item={item} />
    </li>
  );
}
