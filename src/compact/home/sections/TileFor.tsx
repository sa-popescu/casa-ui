// One device as a tile, on Home and on Rooms alike.
import { memo } from 'react';
import { Tile } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TileActions } from '../compactHomeTypes';
import type { HomeTile } from '../homeViewModel';
import { toggleLabelKey } from '../tileToggleLabel';
import { ClimateStepper } from './ClimateStepper';

// Memoized: with the tile objects the view model keeps between builds and
// actions that keep their identity, an update about one device redraws that
// device's tile only.
export const TileFor = memo(function TileFor({
  tile,
  props,
  context,
  narrow = false,
}: {
  tile: HomeTile;
  props: TileActions;
  // Shown before the status in the summary rows ("Kitchen · On").
  context?: string;
  // One column even when the tile is wide in its room ("On now").
  narrow?: boolean;
}) {
  const { t } = useI18n();
  const { presentation, widget } = tile;
  const wide = tile.wide && !narrow;
  const status = context ? `${context} · ${presentation.status}` : presentation.status;
  return (
    <Tile
      name={presentation.name}
      status={status}
      icon={presentation.icon}
      tone={presentation.tone}
      wide={wide}
      // Running a scene is an action, not a state: no pressed/unpressed.
      isOn={presentation.toggle && presentation.toggle !== 'run' ? presentation.isOn : undefined}
      onToggle={presentation.toggle && props.connection !== 'offline' ? () => props.onToggleTile(widget) : undefined}
      busy={presentation.command === 'pending' || presentation.command === 'slow'}
      toggleLabel={t(toggleLabelKey(presentation.toggle, presentation.isOn, presentation.moving, widget.entityId), { name: presentation.name })}
      onOpen={() => props.onOpenTile(widget)}
      openLabel={t('compact.home.openDetail', { name: presentation.name, status })}
      trailing={
        wide && widget.kind === 'climate'
          ? <ClimateStepper tile={tile} onStep={props.onClimateStep} disabled={props.connection === 'offline'} />
          : wide && presentation.value
            ? <span>{presentation.value}</span>
            : undefined
      }
    />
  );
});
