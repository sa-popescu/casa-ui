// What the pages ask of the radio, wherever it plays: start a station on a
// target, stop it, try again the one that failed.
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { RadioStation, RadioTarget } from '../radioModel';
import type { RadioErrorKind, RadioServiceCaller, RadioStatus } from './radioPlayerTypes';

type RadioPlayActionsSources = {
  activeTargetRef: RefObject<RadioTarget | null>;
  stationRef: RefObject<RadioStation | null>;
  playerAttemptRef: RefObject<number>;
  callServiceRef: RefObject<RadioServiceCaller>;
  selectedTarget: RadioTarget;
  canPlayOnDevice: boolean;
  startDevice: (next: RadioStation) => void;
  stopDevice: () => void;
  endSleep: (after?: Promise<unknown>) => void;
  setStation: Dispatch<SetStateAction<RadioStation | null>>;
  setActiveTarget: Dispatch<SetStateAction<RadioTarget | null>>;
  setStatus: Dispatch<SetStateAction<RadioStatus>>;
  setErrorKind: Dispatch<SetStateAction<RadioErrorKind | null>>;
};

export function useRadioPlayActions({
  activeTargetRef,
  stationRef,
  playerAttemptRef,
  callServiceRef,
  selectedTarget,
  canPlayOnDevice,
  startDevice,
  stopDevice,
  endSleep,
  setStation,
  setActiveTarget,
  setStatus,
  setErrorKind,
}: RadioPlayActionsSources) {
  const stop = useCallback(() => {
    const target = activeTargetRef.current;
    playerAttemptRef.current += 1;
    const stopped =
      target?.kind === 'player'
        ? callServiceRef.current('media_player', 'media_stop', { entity_id: target.entityId })
        : Promise.resolve(true);
    stopDevice();
    setStation(null);
    setActiveTarget(null);
    setStatus('idle');
    setErrorKind(null);
    endSleep(stopped);
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endSleep, stopDevice]);

  const startOn = useCallback(
    (next: RadioStation, target: RadioTarget) => {
      const previous = activeTargetRef.current;
      // One radio at a time: what played before stops, wherever it was.
      if (previous?.kind === 'player' && (target.kind !== 'player' || target.entityId !== previous.entityId)) {
        void callServiceRef.current('media_player', 'media_stop', { entity_id: previous.entityId });
      }
      stopDevice();
      setStation(next);
      setActiveTarget(target);
      setErrorKind(null);

      if (target.kind === 'player') {
        const attempt = ++playerAttemptRef.current;
        setStatus('connecting');
        void callServiceRef.current('music_assistant', 'play_media', {
          entity_id: target.entityId,
          media_id: next.uri,
          media_type: 'radio',
        }).then((accepted) => {
          if (!accepted && attempt === playerAttemptRef.current) {
            setStatus('error');
            setErrorKind('player');
          }
        });
        return;
      }
      startDevice(next);
    },
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startDevice, stopDevice],
  );

  const play = useCallback(
    (next: RadioStation, requested?: RadioTarget) => {
      const target = requested ?? selectedTarget;
      if (target.kind === 'device' && !canPlayOnDevice) return false;
      startOn(next, target);
      return true;
    },
    [canPlayOnDevice, selectedTarget, startOn],
  );

  const retry = useCallback(() => {
    const current = stationRef.current;
    const target = activeTargetRef.current;
    if (current && target) startOn(current, target);
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startOn]);

  return { stop, play, retry };
}
