// The icons a zone can carry, by the key stored in its configuration.

import type { LucideIcon } from 'lucide-react';
import { CloudRain, Droplets, Flower2, Leaf, LeafyGreen, Sprout, TreePine, Trees, Waves } from 'lucide-react';

// The label is rendered as visible text and as the tooltip, so it carries a
// key rather than a word.
const IRRIGATION_ZONE_ICON_OPTIONS = [
  { key: 'sprout', labelKey: 'irrigation.icon.sprout', icon: Sprout },
  { key: 'leaf', labelKey: 'irrigation.icon.leaf', icon: Leaf },
  { key: 'leafy-green', labelKey: 'irrigation.icon.leafyGreen', icon: LeafyGreen },
  { key: 'flower-2', labelKey: 'irrigation.icon.flower', icon: Flower2 },
  { key: 'tree-pine', labelKey: 'irrigation.icon.pine', icon: TreePine },
  { key: 'trees', labelKey: 'irrigation.icon.trees', icon: Trees },
];

export const IRRIGATION_ZONE_ICON_COMPONENTS: Record<string, LucideIcon> = {
  ...Object.fromEntries(IRRIGATION_ZONE_ICON_OPTIONS.map((option) => [option.key, option.icon])),
  droplets: Droplets,
  rain: CloudRain,
  waves: Waves,
};

export const DEFAULT_NEW_ZONE_ICON_KEY = 'sprout';
