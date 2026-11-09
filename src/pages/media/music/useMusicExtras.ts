/**
 * The state behind the Music Assistant extras of a player card: whether the
 * track that plays is a favourite, whether the queue goes on with similar
 * tracks, and the two commands that change them.
 */
import React from 'react';
import { useMusicNowPlaying } from '../../../compact/music/useMusicCover';
import type { RadioPlayer } from '../../../compact/radio/radioModel';
import { useRadioPlayer } from '../../../compact/radio/RadioPlayerContext';
import { useHaApi } from '../../../compact/shell/HaApiContext';
import { publishToast } from '../../../compact/shell/toastBus';
import { useI18n } from '../../../i18n/I18nProvider';
import { MUSIC_FAVORITE_TYPE, MUSIC_PLAY_TYPE, MUSIC_QUEUE_COMMAND_TYPE, isMusicLibraryUri } from '../../../services/musicProtocol';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { musicEntityOf } from './musicEntity';

const NO_PLAYERS: RadioPlayer[] = [];

/** Null when the card is no Music Assistant player, or Home Assistant's API is not there. */
export function useMusicExtras(group: MediaSurfaceGroup) {
  const { t } = useI18n();
  const api = useHaApi();
  const radio = useRadioPlayer();
  const players = radio?.players ?? NO_PLAYERS;
  const player = musicEntityOf(group, players);
  const now = useMusicNowPlaying(player, group.primary.metadata.title);
  // Marked here, before Music Assistant's queue says so.
  const [marked, setMarked] = React.useState<Record<string, boolean>>({});
  const [autoplay, setAutoplay] = React.useState<boolean | null>(null);
  React.useEffect(() => setAutoplay(null), [now.autoplay, player]);

  if (!player || !api) return null;
  const favorite = now.uri ? marked[now.uri] ?? now.favorite : false;
  const autoplayOn = autoplay ?? now.autoplay;
  const ask = (message: Record<string, unknown>) => api.callApi(message, { reportError: false, throwOnError: true });
  const failed = (title: string) => publishToast({ tone: 'failure', title, dedupeKey: `media-extras:${title}` });

  const toggleFavorite = () => {
    const uri = now.uri;
    if (!uri) return;
    const next = !favorite;
    // A provider's track joins the library when marked; the mark comes off
    // only on the library item, in the library.
    if (!next && !isMusicLibraryUri(uri)) return;
    setMarked((current) => ({ ...current, [uri]: next }));
    ask({ type: MUSIC_FAVORITE_TYPE, uri, favorite: next }).catch(() => {
      setMarked((current) => ({ ...current, [uri]: !next }));
      failed(t('music.notice.favoriteFailed'));
    });
  };

  // On: what comes after this track is chosen like it (Music Assistant's
  // radio from the track, in place of what was to come), and the queue never
  // runs dry. Off: the queue plays out and stops.
  const toggleAutoplay = () => {
    const next = !autoplayOn;
    const uri = now.uri;
    setAutoplay(next);
    ask({ type: MUSIC_QUEUE_COMMAND_TYPE, player, command: next ? 'autoplay_on' : 'autoplay_off' }).then(
      () => {
        now.reload();
        if (!next || !uri) return;
        ask({ type: MUSIC_PLAY_TYPE, uris: [uri], player, mode: 'replace_next', radio: true }).catch(() =>
          failed(t('music.now.radioFailed')),
        );
      },
      () => {
        setAutoplay(!next);
        failed(t('music.now.autoplayFailed'));
      },
    );
  };

  // A provider's track that is marked can only be unmarked in the library.
  const fixed = favorite && now.uri !== null && !isMusicLibraryUri(now.uri);
  return { uri: now.uri, favorite, autoplayOn, fixed, toggleFavorite, toggleAutoplay };
}
