import { useEffect, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { WeatherSceneChoice } from '../../../services/lookPreferences';
import { useScreensaverShown } from '../../tablet/screenBus';
import type { WeatherSceneSpec } from '../../weatherScene/sceneModel';
import { WeatherScene } from '../../weatherScene/WeatherScene';

// How far the weather reaches under the hero before it has faded into the page.
const TAIL_PX = 56;

/**
 * The weather behind Home's hero. It is drawn into a layer at the top of the
 * page (CompactHome's scene slot), so it runs from the page's top edge across
 * its full width, under the header too, and fades into the page just under
 * the hero; the hero measures where that is. It rests while the wall
 * tablet's screensaver covers the page.
 */
export function HeroScene({
  spec,
  choice,
  glass,
  slot,
  heroRef,
}: {
  spec: WeatherSceneSpec;
  choice: Exclude<WeatherSceneChoice, 'off'>;
  glass: boolean;
  slot: HTMLElement;
  heroRef: RefObject<HTMLElement | null>;
}) {
  const covered = useScreensaverShown();

  useEffect(() => {
    const hero = heroRef.current;
    const page = slot.parentElement;
    if (!hero || !page) return undefined;
    const update = () => {
      const bottom = hero.getBoundingClientRect().bottom - page.getBoundingClientRect().top + page.scrollTop;
      slot.style.setProperty('--cx-scene-height', `${Math.round(bottom + TAIL_PX)}px`);
    };
    update();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(hero);
    return () => {
      observer?.disconnect();
      slot.style.removeProperty('--cx-scene-height');
    };
  }, [heroRef, slot]);

  return createPortal(
    <WeatherScene spec={spec} mode={choice} glass={glass} paused={covered} fade className="cx-home-scene" />,
    slot,
  );
}
