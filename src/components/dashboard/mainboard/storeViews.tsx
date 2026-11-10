import { MusicMiniPlayer } from '../../../compact/music/MusicMiniPlayer';
import { Suspense, useCallback, useState, type ReactNode } from 'react';
import type { ActivityInboxProps } from '../../../compact/activity/ActivityInbox';
import type { CompactHomeProps } from '../../../compact/home/compactHomeTypes';
import { selectHomeStates } from '../../../compact/home/homeViewModel';
import { RadioPlayerProvider } from '../../../compact/radio/RadioPlayerContext';
import { entityMapEquality, useEntityStates, useHaStates } from '../../../hooks/useHaEntities';
import { useLastKnownHomeStatus } from '../../../hooks/useLastKnownHome';
import type { HaEntityStateMap } from '../../../types/ha';
import { ActivityInbox, CompactHome } from './mainBoardWorkspaces';

/**
 * The board's pages as readers of the entity store: each subscribes to what
 * it shows, so a state change renders that page (or that tile) and not the
 * board around it.
 */

/**
 * The whole map for a page that reads many entities at once (Rooms, Media,
 * Security, Settings). Only the page inside renders again on a change.
 */
export function WithHaStates({
  raw = false,
  children,
}: {
  raw?: boolean;
  children: (states: HaEntityStateMap) => ReactNode;
}) {
  const states = useHaStates({ raw });
  return <>{children(states)}</>;
}

/**
 * The compact Home, which reads only its cards' entities, the people and the
 * weather. While the states are old (Home Assistant is not answering) its
 * tiles show them without their switches; before the first answer after a
 * reload it uses the rooms saved with them.
 */
export function HomeRoute(props: Omit<CompactHomeProps, 'states'>) {
  const lastKnown = useLastKnownHomeStatus();
  const { widgets } = props;
  const areas = props.areas.length === 0 && lastKnown.cachedAreas ? lastKnown.cachedAreas : props.areas;
  const selector = useCallback(
    (states: HaEntityStateMap) => selectHomeStates(states, widgets, areas),
    [areas, widgets],
  );
  const states = useEntityStates(selector, entityMapEquality);
  return (
    <CompactHome {...props} areas={areas} connection={lastKnown.isStale ? 'offline' : props.connection} states={states} />
  );
}

function selectMediaPlayers(states: HaEntityStateMap) {
  const selected: HaEntityStateMap = {};
  for (const [entityId, entity] of Object.entries(states)) {
    if (entityId.startsWith('media_player.')) selected[entityId] = entity;
  }
  return selected;
}

/** The music mini player, which follows the media players only. */
export function StoreMusicMiniPlayer(props: Omit<Parameters<typeof MusicMiniPlayer>[0], 'states'>) {
  const states = useEntityStates(selectMediaPlayers, entityMapEquality);
  return <MusicMiniPlayer {...props} states={states} />;
}

/** The radio, which follows the media players only. */
export function StoreRadioPlayerProvider(props: Omit<Parameters<typeof RadioPlayerProvider>[0], 'states'>) {
  const states = useEntityStates(selectMediaPlayers, entityMapEquality);
  return <RadioPlayerProvider {...props} states={states} />;
}

type FriendlyNames = Record<string, { rawAttributes: { friendly_name?: unknown } }>;

// Each entity's display name, the only thing the activity feed reads.
function selectFriendlyNames(states: HaEntityStateMap): FriendlyNames {
  const names: FriendlyNames = {};
  for (const [entityId, entity] of Object.entries(states)) {
    names[entityId] = { rawAttributes: { friendly_name: entity.rawAttributes?.friendly_name } };
  }
  return names;
}

function sameFriendlyNames(left: FriendlyNames, right: FriendlyNames) {
  if (left === right) return true;
  const leftEntries = Object.entries(left);
  if (leftEntries.length !== Object.keys(right).length) return false;
  return leftEntries.every(([entityId, entry]) => {
    const other = right[entityId];
    return other !== undefined && entry.rawAttributes.friendly_name === other.rawAttributes.friendly_name;
  });
}

/** The Activity inbox, whose feed names entities: it follows renames, not readings. */
export function StoreActivityInbox(
  props: Omit<ActivityInboxProps, 'feed'> & {
    feed: Omit<ActivityInboxProps['feed'], 'haStates'>;
  },
) {
  const names = useEntityStates(selectFriendlyNames, sameFriendlyNames);
  // Mounted from its first opening on: its code is fetched when idle
  // (MainBoard) rather than with the shell, and once there it stays, so it
  // can play its closing animation.
  const [wasOpened, setWasOpened] = useState(props.open);
  if (props.open && !wasOpened) setWasOpened(true);
  if (!wasOpened) return null;
  return (
    <Suspense fallback={null}>
      <ActivityInbox {...props} feed={{ ...props.feed, haStates: names }} />
    </Suspense>
  );
}
