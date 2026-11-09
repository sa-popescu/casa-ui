/**
 * The cover the full player draws, and what happens when it fails to load.
 */
import React from 'react';
import { largeMusicCover } from '../../../compact/music/musicModel';
import { isMusicAssistantCover, useMusicCover } from '../../../compact/music/useMusicCover';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';

// The cover, through the integration's relay when Music Assistant has it on
// its own local address, which a page opened over https cannot load.
export function useCover(group: MediaSurfaceGroup) {
  const { metadata } = group.primary;
  const relayedPlayer = isMusicAssistantCover(metadata.imageUrl) ? group.primary.entityId : null;
  const relayed = useMusicCover(relayedPlayer, metadata.title);
  const url = relayedPlayer ? largeMusicCover(relayed) : metadata.imageUrl;
  const [failed, setFailed] = React.useState<string | null>(null);
  return { url: url && url !== failed ? url : null, onError: () => setFailed(url ?? null) };
}
