/**
 * How the shield looks in each alarm state: its icon, its texts and its
 * colours, and which of those looks a live alarm state maps to.
 */
import {
  AlertTriangle,
  House,
  Loader2,
  Moon,
  Plane,
  Shield,
  ShieldOff,
  ShieldPlus,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import type { TranslationKey } from '../../../i18n/translations';

export type AlarmVisual = {
  icon: LucideIcon;
  badgeKey: TranslationKey;
  helperKey: TranslationKey;
  backgroundColor: string;
  borderColor: string;
  boxShadow: string;
  pulseColor: string;
  ringColor: string;
};

// The shield says the state with its colour and a thin ring. Glows and a
// breathing halo at rest read as an alarm going off, so motion is kept for the
// moments something is actually changing.
export const ALARM_VISUALS = {
  disarmed: {
    icon: ShieldOff,
    badgeKey: 'security.visual.disarmed.badge',
    helperKey: 'security.visual.disarmed.helper',
    backgroundColor: 'rgba(52,199,89,0.18)',
    borderColor: 'rgba(52,199,89,0.52)',
    boxShadow: '0 0 0 6px rgba(52,199,89,0.1)',
    pulseColor: 'rgba(52,199,89,0.65)',
    ringColor: 'rgba(52,199,89,0.9)',
  },
  armed_home: {
    icon: House,
    badgeKey: 'security.visual.armedHome.badge',
    helperKey: 'security.visual.armedHome.helper',
    backgroundColor: 'rgba(255,59,48,0.2)',
    borderColor: 'rgba(255,59,48,0.55)',
    boxShadow: '0 0 0 6px rgba(255,59,48,0.1)',
    pulseColor: 'rgba(255,59,48,0.72)',
    ringColor: 'rgba(255,59,48,0.92)',
  },
  armed_away: {
    icon: Shield,
    badgeKey: 'security.visual.armedAway.badge',
    helperKey: 'security.visual.armedAway.helper',
    backgroundColor: 'rgba(255,59,48,0.24)',
    borderColor: 'rgba(255,59,48,0.6)',
    boxShadow: '0 0 0 6px rgba(255,59,48,0.1)',
    pulseColor: 'rgba(255,59,48,0.8)',
    ringColor: 'rgba(255,59,48,0.94)',
  },
  armed_night: {
    icon: Moon,
    badgeKey: 'security.visual.armedNight.badge',
    helperKey: 'security.visual.armedNight.helper',
    backgroundColor: 'rgba(88,86,214,0.24)',
    borderColor: 'rgba(125,122,255,0.62)',
    boxShadow: '0 0 0 6px rgba(125,122,255,0.1)',
    pulseColor: 'rgba(125,122,255,0.72)',
    ringColor: 'rgba(155,153,255,0.96)',
  },
  armed_vacation: {
    icon: Plane,
    badgeKey: 'security.visual.armedVacation.badge',
    helperKey: 'security.visual.armedVacation.helper',
    backgroundColor: 'rgba(0,122,255,0.22)',
    borderColor: 'rgba(64,156,255,0.58)',
    boxShadow: '0 0 0 6px rgba(64,156,255,0.1)',
    pulseColor: 'rgba(64,156,255,0.7)',
    ringColor: 'rgba(100,180,255,0.96)',
  },
  armed_custom_bypass: {
    icon: ShieldPlus,
    badgeKey: 'security.visual.armedCustomBypass.badge',
    helperKey: 'security.visual.armedCustomBypass.helper',
    backgroundColor: 'rgba(255,159,10,0.22)',
    borderColor: 'rgba(255,179,64,0.6)',
    boxShadow: '0 0 0 6px rgba(255,179,64,0.1)',
    pulseColor: 'rgba(255,179,64,0.72)',
    ringColor: 'rgba(255,195,92,0.98)',
  },
  triggered: {
    icon: AlertTriangle,
    badgeKey: 'security.visual.triggered.badge',
    helperKey: 'security.visual.triggered.helper',
    backgroundColor: 'rgba(255,59,48,0.32)',
    borderColor: 'rgba(255,105,97,0.8)',
    boxShadow: '0 0 0 6px rgba(255,105,97,0.1)',
    pulseColor: 'rgba(255,105,97,0.9)',
    ringColor: 'rgba(255,135,128,1)',
  },
  pending: {
    icon: Loader2,
    badgeKey: 'security.visual.pending.badge',
    helperKey: 'security.visual.pending.helper',
    backgroundColor: 'rgba(255,159,10,0.26)',
    borderColor: 'rgba(255,159,10,0.62)',
    boxShadow: '0 0 0 6px rgba(255,159,10,0.1)',
    pulseColor: 'rgba(255,159,10,0.8)',
    ringColor: 'rgba(255,159,10,0.98)',
  },
  unavailable: {
    icon: WifiOff,
    badgeKey: 'security.visual.unavailable.badge',
    helperKey: 'security.visual.unavailable.helper',
    backgroundColor: 'rgba(142,142,147,0.16)',
    borderColor: 'rgba(142,142,147,0.38)',
    boxShadow: '0 0 0 6px rgba(142,142,147,0.1)',
    pulseColor: 'rgba(142,142,147,0.28)',
    ringColor: 'rgba(174,174,178,0.7)',
  },
} satisfies Record<string, AlarmVisual>;

// The same table, for a lookup by a state Home Assistant sent: any string may
// come in, and a state without a look of its own answers undefined.
export const ALARM_VISUAL_BY_STATE: Readonly<Record<string, AlarmVisual | undefined>> = ALARM_VISUALS;

export function mapAlarmStateForShield(normalizedState: string, fallbackState: string): string {
  if (normalizedState === 'pending' || normalizedState === 'arming' || normalizedState === 'disarming') return 'pending';
  if (ALARM_VISUAL_BY_STATE[normalizedState]) return normalizedState;
  if (normalizedState === 'unknown' || normalizedState === 'unavailable') return 'unavailable';
  return fallbackState;
}
