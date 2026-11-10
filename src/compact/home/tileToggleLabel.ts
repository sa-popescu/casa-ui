// The words for what a tile's icon does when tapped, by the kind of device.
import type { TranslationKey } from '../../i18n/translations';
import type { TileToggle } from './tileModel';

// What the icon does, said the way it happens: "Turn off" would read as
// "unlock" on a lock or say nothing about a cover or a player.
export function toggleLabelKey(toggle: TileToggle, isOn: boolean, moving = false, entityId = ''): TranslationKey {
  switch (toggle) {
    case 'media':
      return isOn ? 'compact.home.pause' : 'compact.home.play';
    case 'cover':
    case 'valve':
      // Something on its way stops on a tap; reversing it is two taps away.
      if (moving) return 'detailDevices.home.stop';
      return isOn ? 'compact.home.coverClose' : 'compact.home.coverOpen';
    case 'vacuum':
      return isOn ? 'compact.home.vacuumPause' : 'compact.home.vacuumStart';
    case 'siren':
      return 'detailDevices.home.silence';
    case 'run': {
      const domain = entityId.split('.')[0];
      return domain === 'scene' ? 'detailDevices.home.activate' : domain === 'script' ? 'detailDevices.home.run' : 'detailDevices.home.press';
    }
    default:
      return isOn ? 'compact.home.turnOff' : 'compact.home.turnOn';
  }
}
