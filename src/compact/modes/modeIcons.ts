import {
  Briefcase,
  Clapperboard,
  DoorOpen,
  House,
  Leaf,
  Moon,
  Palmtree,
  Sunrise,
  Sunset,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { TranslationKey } from '../../i18n/translations';
import type { HouseModeIcon } from '../../services/houseModes';

/** The icon each house mode may carry, on Home and in the editor. */
export const HOUSE_MODE_ICON_COMPONENTS: Record<HouseModeIcon, LucideIcon> = {
  home: House,
  away: DoorOpen,
  night: Moon,
  vacation: Palmtree,
  morning: Sunrise,
  evening: Sunset,
  movie: Clapperboard,
  guests: Users,
  work: Briefcase,
  eco: Leaf,
};

/** What each icon is called, for the editor's icon choice. */
export const HOUSE_MODE_ICON_LABEL_KEYS: Record<HouseModeIcon, TranslationKey> = {
  home: 'houseModes.icon.home',
  away: 'houseModes.icon.away',
  night: 'houseModes.icon.night',
  vacation: 'houseModes.icon.vacation',
  morning: 'houseModes.icon.morning',
  evening: 'houseModes.icon.evening',
  movie: 'houseModes.icon.movie',
  guests: 'houseModes.icon.guests',
  work: 'houseModes.icon.work',
  eco: 'houseModes.icon.eco',
};
