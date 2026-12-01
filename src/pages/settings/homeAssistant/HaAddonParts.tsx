// What the add-on pages share: the add-on's own icon, its state in words and
// as a coloured dot.

import { useState } from 'react';
import { Package } from 'lucide-react';
import type { TranslationKey } from '../../../i18n/translations';
import { haAddonIconPath } from '../../../services/haAddonsProtocol';
import type { StatusTone } from '../statusTone';

const STATE_KEYS: Record<string, TranslationKey> = {
  started: 'haSettings.addons.state.started',
  startup: 'haSettings.addons.state.startup',
  stopped: 'haSettings.addons.state.stopped',
  error: 'haSettings.addons.state.error',
};

export function addonStateKey(state: string | null): TranslationKey {
  return (state && STATE_KEYS[state]) || 'haSettings.addons.state.unknown';
}

export function addonTone(state: string | null): StatusTone {
  if (state === 'started') return 'ok';
  if (state === 'error') return 'danger';
  if (state === 'startup') return 'warn';
  return 'neutral';
}

/** The add-on's icon from Home Assistant, or a box when it has none. */
export function HaAddonIcon({ slug, hasIcon, size = 40 }: { slug: string; hasIcon: boolean; size?: number }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };
  if (!hasIcon || failed) {
    return (
      <span
        aria-hidden="true"
        style={box}
        className="flex shrink-0 items-center justify-center rounded-xl bg-[color:var(--ui-fill-tertiary)] text-[color:var(--ui-text-secondary)]"
      >
        <Package size={Math.round(size / 2)} />
      </span>
    );
  }
  return (
    <img
      src={haAddonIconPath(slug)}
      alt=""
      loading="lazy"
      style={box}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-xl object-contain"
    />
  );
}
