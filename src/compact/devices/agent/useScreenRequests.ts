// What another device asks of this screen: black, a dark layer over the page,
// and no touches for a while.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { endBlackScreen, setBlackScreen, setBlackScreenTouchLocked, subscribeBlackScreen } from '../blackScreen';

type ScreenRequestSources = {
  report: () => void;
  // The refs are what is reported; the state beside each is what is drawn.
  dimRef: RefObject<number>;
  lockedRef: RefObject<boolean>;
};

export function useScreenRequests({ report, dimRef, lockedRef }: ScreenRequestSources) {
  const [dim, setDim] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const lockTimer = useRef<number | null>(null);

  // The black screen is shared with this device's own button (blackScreen.ts);
  // whoever turns it on or off, the change is reported.
  // Asked for from afar it ends at the first tap; ended from afar, the
  // camera's black screen mode ends with it.
  const showBlack = useCallback((shown: boolean) => (shown ? setBlackScreen(true) : endBlackScreen()), []);
  useEffect(() => subscribeBlackScreen(report), [report]);

  const applyDim = useCallback(
    (level: number) => {
      dimRef.current = level;
      setDim(level);
      report();
    },
    [dimRef, report],
  );

  const unlockTouch = useCallback(() => {
    if (lockTimer.current !== null) window.clearTimeout(lockTimer.current);
    lockTimer.current = null;
    lockedRef.current = false;
    setBlackScreenTouchLocked(false);
    setLockedUntil(null);
    report();
  }, [lockedRef, report]);

  // Touches are ignored for a while and always come back by themselves, so a
  // device can never be left locked by a mistake made somewhere else.
  const lockTouch = useCallback(
    (seconds: number) => {
      if (lockTimer.current !== null) window.clearTimeout(lockTimer.current);
      lockTimer.current = window.setTimeout(unlockTouch, seconds * 1000);
      lockedRef.current = true;
      setBlackScreenTouchLocked(true);
      setLockedUntil(Date.now() + seconds * 1000);
      report();
    },
    [lockedRef, report, unlockTouch],
  );

  return { showBlack, dim, applyDim, lockedUntil, lockTouch, unlockTouch, lockTimer };
}
