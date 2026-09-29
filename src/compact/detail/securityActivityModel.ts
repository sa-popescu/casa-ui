import { DoorOpen, History, Lock, LockOpen, Shield, ShieldCheck, ShieldOff, Siren, WifiOff, type LucideIcon } from 'lucide-react';
import type { TranslationKey } from '../../i18n/translations';

// A lock's or an alarm panel's recent state changes, as MainBoard reads them
// from Home Assistant's logbook for the open card (the same timeline the full
// panels showed). The status says whether the list is still loading, empty,
// or could not be read.
export type DetailActivityStatus = 'idle' | 'loading' | 'available' | 'empty' | 'unavailable' | 'offline';

export type DetailActivityEntry = {
  id: string;
  timestampMs: number;
  // The logbook phrase MainBoard chose for the change (surface.logbook.*).
  verbKey?: string;
  // Who did it, when Home Assistant recorded a person; missing for
  // automations and the device itself.
  actor?: string;
};

export type DetailActivity = {
  status: DetailActivityStatus;
  // The look-back the card asks for, 24 hours unless set otherwise.
  hours: number;
  entries: DetailActivityEntry[];
};

type ActivityLook = { labelKey: TranslationKey; icon: LucideIcon };

const LOOKS: Record<string, ActivityLook> = {
  'surface.logbook.lock.locked': { labelKey: 'detail.lock.state.locked', icon: Lock },
  'surface.logbook.lock.unlocked': { labelKey: 'detail.lock.state.unlocked', icon: LockOpen },
  'surface.logbook.lock.opened': { labelKey: 'detail.lock.state.open', icon: DoorOpen },
  'surface.logbook.lock.unavailable': { labelKey: 'detail.activity.unavailable', icon: WifiOff },
  'surface.logbook.alarm.disarmed': { labelKey: 'detail.alarm.state.disarmed', icon: ShieldOff },
  'surface.logbook.alarm.armedHome': { labelKey: 'detail.alarm.state.armed_home', icon: ShieldCheck },
  'surface.logbook.alarm.armedAway': { labelKey: 'detail.alarm.state.armed_away', icon: ShieldCheck },
  'surface.logbook.alarm.armedNight': { labelKey: 'detail.alarm.state.armed_night', icon: ShieldCheck },
  'surface.logbook.alarm.armedVacation': { labelKey: 'detail.alarm.state.armed_vacation', icon: ShieldCheck },
  'surface.logbook.alarm.armedCustomBypass': { labelKey: 'detail.alarm.state.armed_custom_bypass', icon: ShieldCheck },
  'surface.logbook.alarm.triggered': { labelKey: 'detail.alarm.state.triggered', icon: Siren },
  'surface.logbook.alarm.arming': { labelKey: 'detail.alarm.state.arming', icon: Shield },
  'surface.logbook.alarm.disarming': { labelKey: 'detail.alarm.state.disarming', icon: Shield },
};

const OTHER_CHANGE: ActivityLook = { labelKey: 'detail.activity.changed', icon: History };

// "Unlocked", "Armed, away": the entry as a short state, the device's name
// being the sheet's title already.
export function activityLook(verbKey: string | undefined): ActivityLook {
  return (verbKey && LOOKS[verbKey]) || OTHER_CHANGE;
}

// The three forms Intl.PluralRules names (one, few, other): Romanian needs
// "de" from 20 up.
export function pluralForm(rules: Intl.PluralRules, count: number): 'one' | 'few' | 'other' {
  const form = rules.select(count);
  return form === 'one' || form === 'few' ? form : 'other';
}
