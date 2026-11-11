// The lock screen and headset buttons, answered by the radio player.
import { useEffect, useRef, type RefObject } from 'react';
import { hasMediaSession } from './radioDeviceSupport';

type RadioLockScreenButtonsSources = {
  pause: () => void;
  resume: () => void;
  stopRef: RefObject<() => void>;
};

export function useRadioLockScreenButtons({ pause, resume, stopRef }: RadioLockScreenButtonsSources) {
  // Lock screen and headset buttons. Pause lets the stream go; play takes
  // the station up again (also after it failed).
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const resumeRef = useRef(resume);
  resumeRef.current = resume;
  useEffect(() => {
    if (!hasMediaSession()) return undefined;
    const session = navigator.mediaSession;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => resumeRef.current()],
      ['pause', () => pauseRef.current()],
      ['stop', () => stopRef.current()],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // An action this browser does not know.
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          session.setActionHandler(action, null);
        } catch {
          // Same as above.
        }
      }
    };
    // What the provider hands over (refs, setters, helpers that only read refs)
    // stays out of the list, as it did inside the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
