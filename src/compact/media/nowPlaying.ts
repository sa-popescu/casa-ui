import type { HaEntityState, HaEntityStateMap } from '../../types/ha';

/**
 * What plays in the house, for the places that show one player in small: the
 * screensaver of a wall tablet and the strip under the baby monitor. Music
 * only: what a television shows is left to the television.
 */

const MEDIA_PLAYER_PREFIX = 'media_player.';

// Films, series, channels and apps are a screen's business, not a player's.
const SCREEN_CONTENT: ReadonlySet<string> = new Set(['tvshow', 'movie', 'video', 'channel', 'game', 'app', 'image']);

// Home Assistant's MediaPlayerEntityFeature bits.
const FEATURE_PAUSE = 1;
const FEATURE_PREVIOUS_TRACK = 16;
const FEATURE_NEXT_TRACK = 32;

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

function hasMusic(entity: HaEntityState): boolean {
  const attributes = entity.rawAttributes ?? {};
  if (attributes.device_class === 'tv') return false;
  const contentType = text(attributes.media_content_type);
  if (contentType && SCREEN_CONTENT.has(contentType)) return false;
  // A player with nothing to name (a television in an app) has nothing to show.
  return text(attributes.media_title) !== null;
}

/** A player that plays something with a title and is not a television. */
export function isMusicPlaying(entity: HaEntityState | undefined): boolean {
  return Boolean(entity) && entity!.state === 'playing' && hasMusic(entity!);
}

function isMusicPaused(entity: HaEntityState | undefined): boolean {
  return Boolean(entity) && entity!.state === 'paused' && hasMusic(entity!);
}

/** The players worth a look: music, playing or paused. Small, so it can be selected from the store. */
export function selectMusicPlayers(states: HaEntityStateMap): HaEntityStateMap {
  const selected: HaEntityStateMap = {};
  for (const entityId of Object.keys(states)) {
    if (!entityId.startsWith(MEDIA_PLAYER_PREFIX)) continue;
    const entity = states[entityId];
    if (isMusicPlaying(entity) || isMusicPaused(entity)) selected[entityId] = entity!;
  }
  return selected;
}

// A Music Assistant player carries the title, the cover and the queue of what
// it plays; the entity it plays through (a cast device, a browser) often does not.
const isMusicAssistantPlayer = (entity: HaEntityState | undefined) =>
  text(entity?.rawAttributes?.mass_player_type) !== null;

export type NowPlayingOptions = {
  // This device's own players, most wanted first.
  preferred: readonly string[];
  // device: only the preferred ones. house: any music player after them.
  scope: 'device' | 'house';
  // The player shown last: it stays while paused, so it can be resumed from here.
  kept?: string | null;
};

/** The player to show, or null when nothing plays. */
export function pickNowPlaying(states: HaEntityStateMap, { preferred, scope, kept = null }: NowPlayingOptions): string | null {
  for (const entityId of preferred) {
    if (isMusicPlaying(states[entityId])) return entityId;
  }
  if (scope === 'house') {
    const others = Object.keys(states)
      .filter((entityId) => entityId.startsWith(MEDIA_PLAYER_PREFIX) && isMusicPlaying(states[entityId]))
      .sort((left, right) => {
        const byKind = Number(isMusicAssistantPlayer(states[right])) - Number(isMusicAssistantPlayer(states[left]));
        return byKind !== 0 ? byKind : left.localeCompare(right);
      });
    if (others[0]) return others[0];
  }
  if (kept && isMusicPaused(states[kept]) && (scope === 'house' || preferred.includes(kept))) return kept;
  return null;
}

export type NowPlayingView = {
  entityId: string;
  title: string;
  artist: string | null;
  // The entity's own picture address, which may be one the page cannot load
  // (see useMusicCover); null when it has none.
  picture: string | null;
  // The player's name in Home Assistant.
  name: string;
  playing: boolean;
  // 0..1, or null when the player takes no volume.
  volume: number | null;
  canPause: boolean;
  canPrevious: boolean;
  canNext: boolean;
};

export function describeNowPlaying(entityId: string, entity: HaEntityState): NowPlayingView {
  const attributes = entity.rawAttributes ?? {};
  const features =
    typeof attributes.supported_features === 'number' ? attributes.supported_features : (entity.supportedFeatures ?? 0);
  const name = text(attributes.friendly_name) ?? entityId;
  return {
    entityId,
    title: text(attributes.media_title) ?? name,
    artist: text(attributes.media_artist),
    picture: text(attributes.entity_picture),
    name,
    playing: entity.state === 'playing',
    volume: typeof attributes.volume_level === 'number' ? attributes.volume_level : null,
    canPause: (features & FEATURE_PAUSE) !== 0,
    canPrevious: (features & FEATURE_PREVIOUS_TRACK) !== 0,
    canNext: (features & FEATURE_NEXT_TRACK) !== 0,
  };
}

/** The media_player service that stops or starts the sound again. */
export function nowPlayingToggleService(view: Pick<NowPlayingView, 'playing' | 'canPause'>): string {
  if (!view.playing) return 'media_play';
  // A live stream on a player that cannot pause is stopped instead.
  return view.canPause ? 'media_pause' : 'media_stop';
}
