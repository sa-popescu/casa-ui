// The shapes the guided setup coachmark works with: the measured target,
// the size of the callout and where the callout is placed.

export type TargetSnapshot = {
  element: HTMLElement;
  top: number;
  left: number;
  width: number;
  height: number;
  borderRadius: string;
};

export type CoachmarkSize = {
  width: number;
  height: number;
};

export type CoachmarkPlacement = {
  top: number;
  left: number;
  side: 'above' | 'below' | 'left' | 'right' | 'center';
};
