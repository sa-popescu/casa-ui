// What every group of the wall tablet settings page is handed: this device's
// settings and the way to change them.
import type { WallTabletSettings } from '../../../services/wallTabletSettings';

export type SettingsGroupProps = {
  settings: WallTabletSettings;
  update: (patch: Partial<WallTabletSettings>) => void;
};
