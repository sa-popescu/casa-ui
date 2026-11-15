import { useId } from 'react';
import { SegmentedControl } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import { ACTIVE_TILE_STYLES, useLookPreferences, type ActiveTileStyle } from '../../../services/lookPreferences';

/**
 * Settings › Appearance: how a tile that is on looks on this device, outlined
 * in the colour of what it is with a soft light, or filled with that colour.
 */
export function TileStyleSettings() {
  const { t } = useI18n();
  const [preferences, update] = useLookPreferences();
  const titleId = useId();
  const labels: Record<ActiveTileStyle, string> = {
    outline: t('settings.appearance.tiles.outline'),
    filled: t('settings.appearance.tiles.filled'),
  };

  return (
    <section className="mt-6" aria-labelledby={titleId} data-testid="tile-style-settings">
      <h2 id={titleId} className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]">
        {t('settings.appearance.tiles.title')}
      </h2>
      <div className="dashboard-content-surface flex flex-col gap-2 rounded-xl px-4 py-3">
        <SegmentedControl
          label={t('settings.appearance.tiles.title')}
          options={ACTIVE_TILE_STYLES.map((value) => ({ value, label: labels[value] }))}
          value={preferences.activeTiles}
          onChange={(activeTiles) => update({ activeTiles })}
        />
        <p className="text-xs leading-5 text-[color:var(--ui-text-secondary)]">{t('settings.appearance.tiles.hint')}</p>
      </div>
    </section>
  );
}
