// Decides where the guided setup callout goes next to its target, so that it
// stays inside the viewport and does not cover the control it explains.

import { clamp } from '../../../utils/values';
import type { CoachmarkPlacement, CoachmarkSize, TargetSnapshot } from './guidedSetupTypes';

const COACHMARK_MARGIN = 16;
const COACHMARK_TARGET_GAP = 18;

export function resolveCoachmarkPlacement({
  target,
  viewportWidth,
  viewportHeight,
  coachmark,
}: {
  target: TargetSnapshot | null;
  viewportWidth: number;
  viewportHeight: number;
  coachmark: CoachmarkSize;
}): CoachmarkPlacement {
  const maxLeft = viewportWidth - coachmark.width - COACHMARK_MARGIN;
  const maxTop = viewportHeight - coachmark.height - COACHMARK_MARGIN;

  if (!target) {
    return {
      side: 'center',
      left: clamp((viewportWidth - coachmark.width) / 2, COACHMARK_MARGIN, maxLeft),
      top: clamp((viewportHeight - coachmark.height) / 2, COACHMARK_MARGIN, maxTop),
    };
  }

  const targetRight = target.left + target.width;
  const targetBottom = target.top + target.height;
  const targetCenterX = target.left + target.width / 2;
  const targetCenterY = target.top + target.height / 2;
  const room = {
    right: viewportWidth - COACHMARK_MARGIN - targetRight - COACHMARK_TARGET_GAP,
    left: target.left - COACHMARK_MARGIN - COACHMARK_TARGET_GAP,
    below: viewportHeight - COACHMARK_MARGIN - targetBottom - COACHMARK_TARGET_GAP,
    above: target.top - COACHMARK_MARGIN - COACHMARK_TARGET_GAP,
  };

  const fits = {
    right: room.right >= coachmark.width,
    left: room.left >= coachmark.width,
    below: room.below >= coachmark.height,
    above: room.above >= coachmark.height,
  };

  // Controls close to a lateral edge are easier to understand when the
  // explanation opens beside them. This also keeps bottom navigation targets
  // visible instead of covering them with a tall callout.
  if (targetCenterX <= viewportWidth * 0.34 && fits.right) {
    return {
      side: 'right',
      left: targetRight + COACHMARK_TARGET_GAP,
      top: clamp(targetCenterY - coachmark.height / 2, COACHMARK_MARGIN, maxTop),
    };
  }
  if (targetCenterX >= viewportWidth * 0.66 && fits.left) {
    return {
      side: 'left',
      left: target.left - COACHMARK_TARGET_GAP - coachmark.width,
      top: clamp(targetCenterY - coachmark.height / 2, COACHMARK_MARGIN, maxTop),
    };
  }
  if (targetCenterY >= viewportHeight * 0.6 && fits.above) {
    return {
      side: 'above',
      left: clamp(targetCenterX - coachmark.width / 2, COACHMARK_MARGIN, maxLeft),
      top: target.top - COACHMARK_TARGET_GAP - coachmark.height,
    };
  }
  if (targetCenterY <= viewportHeight * 0.4 && fits.below) {
    return {
      side: 'below',
      left: clamp(targetCenterX - coachmark.width / 2, COACHMARK_MARGIN, maxLeft),
      top: targetBottom + COACHMARK_TARGET_GAP,
    };
  }

  const candidates = [
    { side: 'right' as const, room: room.right, required: coachmark.width },
    { side: 'left' as const, room: room.left, required: coachmark.width },
    { side: 'below' as const, room: room.below, required: coachmark.height },
    { side: 'above' as const, room: room.above, required: coachmark.height },
  ]
    .filter((candidate) => candidate.room >= candidate.required)
    .sort((first, second) => (second.room - second.required) - (first.room - first.required));

  const side = candidates[0]?.side;
  if (side === 'right' || side === 'left') {
    return {
      side,
      left: side === 'right'
        ? targetRight + COACHMARK_TARGET_GAP
        : target.left - COACHMARK_TARGET_GAP - coachmark.width,
      top: clamp(targetCenterY - coachmark.height / 2, COACHMARK_MARGIN, maxTop),
    };
  }
  if (side === 'above' || side === 'below') {
    return {
      side,
      left: clamp(targetCenterX - coachmark.width / 2, COACHMARK_MARGIN, maxLeft),
      top: side === 'below'
        ? targetBottom + COACHMARK_TARGET_GAP
        : target.top - COACHMARK_TARGET_GAP - coachmark.height,
    };
  }

  // Very small viewports may not have a fully free side. Keep the callout
  // inside the viewport and place it on the half furthest from the target.
  const preferTop = targetCenterY >= viewportHeight / 2;
  return {
    side: preferTop ? 'above' : 'below',
    left: clamp(targetCenterX - coachmark.width / 2, COACHMARK_MARGIN, maxLeft),
    top: preferTop ? COACHMARK_MARGIN : maxTop,
  };
}
