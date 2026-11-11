// The sleep timer's fade: lowering this device or a player step by step, and
// giving the volume back when the timer ends.
import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { HaEntityStateMap } from '../../../types/ha';
import { playerVolume, roundVolume, type RadioTarget } from '../radioModel';
import { PLAYER_FADE_STEP_MS } from './radioPlayerTimings';
import type { RadioPlayerFade, RadioServiceCaller, RadioSleepTimer } from './radioPlayerTypes';

type RadioSleepFadeSources = {
  fadeLevelRef: RefObject<number>;
  playerFadeRef: RefObject<RadioPlayerFade | null>;
  activeTargetRef: RefObject<RadioTarget | null>;
  statesRef: RefObject<HaEntityStateMap>;
  callServiceRef: RefObject<RadioServiceCaller>;
  applyDeviceVolume: () => void;
  setSleepTimerState: Dispatch<SetStateAction<RadioSleepTimer | null>>;
};

export function useRadioSleepFade({
  fadeLevelRef,
  playerFadeRef,
  activeTargetRef,
  statesRef,
  callServiceRef,
  applyDeviceVolume,
  setSleepTimerState,
}: RadioSleepFadeSources) {
  // Ends the timer and gives back what its fade lowered; a player's volume
  // only after `after` (its stop), so the station does not come back loud.
  const endSleep = useCallback((after: Promise<unknown> = Promise.resolve()) => {
    setSleepTimerState(null);
    fadeLevelRef.current = 1;
    applyDeviceVolume();
    const playerFade = playerFadeRef.current;
    playerFadeRef.current = null;
    if (playerFade) {
      void after.then(() =>
        callServiceRef.current('media_player', 'volume_set', {
          entity_id: playerFade.entityId,
          volume_level: playerFade.base,
        }),
      );
    }
    // applyDeviceVolume is made anew by the provider on every render and only
    // reads refs. Listed, it would rebuild endSleep on every render, and with it
    // stop, the sleep timer and the context value. The refs and the setter stay
    // out of the list with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fadeTo = (level: number) => {
    const target = activeTargetRef.current;
    if (target?.kind === 'device') {
      fadeLevelRef.current = level;
      applyDeviceVolume();
      return;
    }
    if (target?.kind !== 'player') return;
    let playerFade = playerFadeRef.current;
    if (!playerFade || playerFade.entityId !== target.entityId) {
      if (playerFade) {
        void callServiceRef.current('media_player', 'volume_set', {
          entity_id: playerFade.entityId,
          volume_level: playerFade.base,
        });
      }
      const base = playerVolume(statesRef.current[target.entityId]?.rawAttributes);
      // A player that does not say how loud it is simply stops at the end.
      if (base === null) {
        playerFadeRef.current = null;
        return;
      }
      playerFade = { entityId: target.entityId, base: roundVolume(base), lastStepAt: 0 };
      playerFadeRef.current = playerFade;
    }
    const now = Date.now();
    if (now - playerFade.lastStepAt < PLAYER_FADE_STEP_MS) return;
    playerFade.lastStepAt = now;
    void callServiceRef.current('media_player', 'volume_set', {
      entity_id: target.entityId,
      volume_level: roundVolume(playerFade.base * level),
    });
  };
  const fadeToRef = useRef(fadeTo);
  fadeToRef.current = fadeTo;

  return { endSleep, fadeToRef };
}
