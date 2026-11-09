// One device of a room as a tile. An unlocked lock gets an icon that locks it;
// every other tile is the one Home draws.
import { Tile } from '../../../components/compact';
import { TileFor } from '../../../compact/home/CompactHome';
import type { HomeTile } from '../../../compact/home/homeViewModel';
import { useI18n } from '../../../i18n/I18nProvider';
import { useRoomsTranslations } from '../../../i18n/roomsTranslations';
import type { RoomTileControls } from './useRoomTiles';

export function RoomTile({ tile, controls }: { tile: HomeTile; controls: RoomTileControls }) {
  const rt = useRoomsTranslations();
  const { t } = useI18n();
  const { widget, presentation } = tile;
  if (widget.kind === 'lock' && controls.canLockFromTile(tile)) {
    return (
      <Tile
        name={presentation.name}
        status={presentation.status}
        icon={presentation.icon}
        tone={presentation.tone}
        onToggle={() => controls.lockFromTile(widget)}
        toggleLabel={rt('lockNamed', { name: presentation.name })}
        onOpen={() => controls.openRoomTile(widget)}
        openLabel={t('compact.home.openDetail', { name: presentation.name, status: presentation.status })}
      />
    );
  }
  return <TileFor tile={tile} props={controls.tileActions} />;
}
