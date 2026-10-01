import { Star } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { useMusicActions } from './MusicActions';
import { MusicArtwork } from './MusicArtwork';
import { MusicItemMenu } from './MusicItemMenu';
import { formatMusicDuration, musicItemOpens, musicSubtitle, musicTitle, type MusicItem } from './musicModel';

type MusicEntryProps = {
  item: MusicItem;
  // An artist, an album, a playlist or a podcast opens its page; anything
  // else plays.
  onOpen: (item: MusicItem) => void;
  // A numbered song of an album.
  position?: number;
  // A song of an album or a playlist: the tap plays that from this song on,
  // and the "…" keeps playing this song alone.
  onPlayFrom?: (item: MusicItem) => void;
};

/**
 * One item of the library: a card with its cover in a grid (tablets and
 * desktops), a row on phones and in song lists (music.css decides). The main
 * button opens an artist, album, playlist or podcast and plays a song or a
 * station now (in an album or a playlist, from that song on); the "…" beside
 * it has the other ways to play and the favourite.
 */
export function MusicEntry({ item, onOpen, position, onPlayFrom }: MusicEntryProps) {
  const { t } = useI18n();
  const actions = useMusicActions();
  const name = musicTitle(item);
  const subtitle = musicSubtitle(item);
  const duration = formatMusicDuration(item.duration);
  const favorite = actions.isFavorite(item);
  const opens = musicItemOpens(item.kind);
  const action = opens
    ? t('music.action.open', { name })
    : onPlayFrom
      ? t('music.action.playFromNamed', { name })
      : t('music.action.play', { name });
  const label = [action, subtitle, favorite ? t('music.favorite.marker') : null].filter(Boolean).join(', ');
  const activate = () => {
    if (opens) onOpen(item);
    else if (onPlayFrom) onPlayFrom(item);
    else void actions.play([item.uri], 'play');
  };

  return (
    <li className="cx-music-entry" data-kind={item.kind}>
      <button type="button" className="cx-music-entry__main" aria-label={label} onClick={activate}>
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
      <MusicItemMenu item={item} onPlayFrom={onPlayFrom ? () => onPlayFrom(item) : undefined} />
    </li>
  );
}
