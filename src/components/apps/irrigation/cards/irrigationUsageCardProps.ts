// The water figures the two consumption cards are given.

export type UsageCardProps = {
  /** Null when no water meter is configured, so nothing is invented. */
  usage: number | null;
  average: number | null;
  savingsLabel: string | null;
  positiveSavings: boolean;
  bars: readonly number[];
};
