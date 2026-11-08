import type { ReactNode } from 'react';
import { LazyMotion, MotionConfig } from 'framer-motion';

const loadMotionFeatures = () => import('./motionFeatures').then((module) => module.default);

/**
 * Animations for the whole app, without their weight up front.
 *
 * Components animate with `m.div` and friends (never `motion.div`, which
 * would bring every feature back: ESLint stops that import). The features
 * arrive in their own chunk right after the first render; until then an
 * element simply shows without animating, and an element on its way out of
 * an AnimatePresence is removed at once instead of waiting for an exit that
 * cannot play. `strict` makes a stray `motion.*` component throw in
 * development instead of quietly loading everything again.
 *
 * reducedMotion="user" follows the system's "reduce motion" setting.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotionFeatures} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
