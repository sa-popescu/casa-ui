import { CircleCheck, Play } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import { useMusicActions } from './MusicActions';
import { MusicItemMenu } from './MusicItemMenu';
import { episodeProgress, formatEpisodeDate, formatMusicDuration, musicTitle, type MusicItem, type MusicTrackPage } from './musicModel';

// The integration lists a podcast's newest 1000 episodes at most.
const MAX_LISTED_EPISODES = 1000;

/**
 * One episode: its title, day, length and where it stands (new, started with
 * the minutes left and a bar, or played). The tap plays it on the chosen
 * player, from where it stopped when Music Assistant knows; the "…" has the
 * other ways to play and the played mark.
 */
function MusicEpisodeRow({ item }: { item: MusicItem }) {
  const { t, formatDate } = useI18n();
  const actions = useMusicActions();
  const name = musicTitle(item);
  const progress = episodeProgress(item, actions.playedMark(item.uri));
  const started = progress.state === 'started';
  const status =
    progress.state === 'played'
      ? t('music.episode.played')
      : progress.minutesLeft !== null
        ? t('music.episode.left', { count: progress.minutesLeft })
        : started
          ? t('music.episode.started')
          : null;
  const meta = [formatEpisodeDate(item.date, formatDate), formatMusicDuration(item.duration), status].filter(Boolean).join(' · ');
  const label = [t(started ? 'music.action.continueNamed' : 'music.action.play', { name }), meta].filter(Boolean).join(', ');
  const Icon = progress.state === 'played' ? CircleCheck : Play;

  return (
    <li className="cx-music-entry cx-music-episode" data-state={progress.state}>
      <button type="button" className="cx-music-entry__main" aria-label={label} onClick={() => void actions.play([item.uri], 'play')}>
        <span className="cx-music-episode__glyph" aria-hidden="true">
          <Icon size={18} fill={progress.state === 'played' ? 'none' : 'currentColor'} />
        </span>
        <span className="cx-music-entry__text" aria-hidden="true">
          <span className="cx-music-episode__name">{name}</span>
          {meta ? <span className="cx-music-entry__subtitle">{meta}</span> : null}
          {progress.fraction !== null ? (
            <span className="cx-music-episode__bar">
              <span style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
            </span>
          ) : null}
        </span>
      </button>
      <MusicItemMenu item={item} />
    </li>
  );
}

type MusicEpisodeListProps = {
  episodes: MusicTrackPage;
  loadingMore: boolean;
  onMore: () => void;
};

/** A podcast's episodes in its sheet, the newest first, a page at a time. */
export function MusicEpisodeList({ episodes, loadingMore, onMore }: MusicEpisodeListProps) {
  const { t } = useI18n();
  return (
    <section className="cx-music-section" aria-labelledby="music-detail-episodes">
      <h3 id="music-detail-episodes" className="cx-music-section__title">{t('music.detail.episodes')}</h3>
      {episodes.items.length === 0 ? <p className="cx-music-note">{t('music.detail.noEpisodes')}</p> : null}
      <ul className="cx-music-list">
        {episodes.items.map((episode) => (
          <MusicEpisodeRow key={episode.uri} item={episode} />
        ))}
      </ul>
      {episodes.hasMore ? (
        <button type="button" className="cx-radio-chip cx-music-more" disabled={loadingMore} onClick={onMore}>
          {t('music.loadMore')}
        </button>
      ) : null}
      {!episodes.hasMore && episodes.total >= MAX_LISTED_EPISODES ? (
        <p className="cx-music-note">{t('music.detail.firstEpisodes', { count: episodes.total })}</p>
      ) : null}
    </section>
  );
}
