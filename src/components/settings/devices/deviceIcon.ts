// The icon a device is shown with, from the kinds of entity it has.

import {
  Camera,
  Gauge,
  Lightbulb,
  LockKeyhole,
  Plug,
  Router,
  Speaker,
  Thermometer,
  type LucideIcon,
} from 'lucide-react';
import type { DeviceHealthSnapshot } from '../deviceHealthModel';

const DOMAIN_ICONS: Record<string, LucideIcon> = {
  camera: Camera,
  climate: Thermometer,
  light: Lightbulb,
  lock: LockKeyhole,
  media_player: Speaker,
  sensor: Gauge,
  switch: Plug,
};

export function deviceIcon(device: DeviceHealthSnapshot) {
  const preferredDomains = ['lock', 'camera', 'climate', 'light', 'media_player', 'switch', 'sensor'];
  const domain = preferredDomains.find((candidate) =>
    device.entities.some((entity) => entity.domain === candidate),
  );
  return domain ? DOMAIN_ICONS[domain] ?? Router : Router;
}
