// The types of a compact tile: what it shows, what its icon well does, and
// how far the entity map behind it can be trusted.
import type { LucideIcon } from 'lucide-react';
import type { TileTone } from '../../../components/compact';
import type { TranslationKey } from '../../../i18n/translations';

export type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

// What the icon well does for this kind of device. `null` means the tile only
// opens the detail (cameras, sensors, the alarm, settings). `run` fires a
// scene, a script or a button; it is an action, not a state. `siren` only
// silences a siren that is sounding.
export type TileToggle =
  | 'light'
  | 'switch'
  | 'fan'
  | 'climate'
  | 'media'
  | 'cover'
  | 'lock'
  | 'vacuum'
  | 'humidifier'
  | 'water_heater'
  | 'valve'
  | 'siren'
  | 'run'
  | null;

export type TilePresentation = {
  name: string;
  status: string;
  tone: TileTone;
  icon: LucideIcon;
  isOn: boolean;
  unavailable: boolean;
  toggle: TileToggle;
  // Climate shows its set point next to the name and gets a stepper.
  setpoint?: number;
  setpointStep?: number;
  // The unit's limits, so the stepper stops at them.
  setpointMin?: number;
  setpointMax?: number;
  // A cover or valve on its way: a tap stops it rather than reversing it.
  moving?: boolean;
  // A short value for the right edge of a wide tile, e.g. "35%".
  value?: string;
  // What happened to the last tap: sent and waiting, slow to answer, failed.
  command?: 'pending' | 'slow' | 'failed';
};

// Whether the entity map can be trusted: before the first states arrive, or
// while Home Assistant cannot be reached, a missing entity is not "unavailable".
export type TileConnection = 'connected' | 'loading' | 'offline';

export type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;
