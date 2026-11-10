// What one irrigation zone looks like to the cards that draw it.

import type { LucideIcon } from 'lucide-react';

export type IrrigationZoneCardModel = {
  id: string;
  name: string;
  detail: string;
  status: string;
  progress: number;
  icon: LucideIcon;
  manualDurationMin: number;
  maximumManualDurationMin?: number;
  manualRemainingSeconds: number;
  isManualActive: boolean;
  isCommandPending?: boolean;
  entityId: string;
};
