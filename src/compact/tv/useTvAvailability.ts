import { useCallback, useMemo, useState } from 'react';
import { tvAvailability, tvPlayableFilter } from './tvAvailability';
import { useTvDeviceSupport } from './tvDeviceSupport';
import type { TvChannel } from './tvModel';
import { readTvOnlyPlayable, writeTvOnlyPlayable } from './tvStorage';

/**
 * What plays on this device, and the filter "only what plays here", which a
 * device without Widevine starts with on and remembers once changed.
 */
export function useTvAvailability(channels: readonly TvChannel[]) {
  const support = useTvDeviceSupport();
  const availability = useMemo(() => tvAvailability(channels, support), [channels, support]);
  const [stored, setStored] = useState<boolean | null>(readTvOnlyPlayable);
  const filter = tvPlayableFilter(availability, stored);
  const setOnlyPlayable = useCallback((on: boolean) => {
    setStored(on);
    writeTvOnlyPlayable(on);
  }, []);
  return { availability, filter, setOnlyPlayable };
}
