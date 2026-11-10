// One room on Home: its header with the readings, then its tiles, or its
// edit rows while the layout is edited.
import { ChevronRight } from 'lucide-react';
import { LinkButton, SectionHeader, TileGrid } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CompactHomeProps, TileActions } from '../compactHomeTypes';
import type { HomeGroup } from '../homeViewModel';
import { EditRow } from './EditRow';
import { TileFor } from './TileFor';

export function RoomGroup({ group, props, tileActions }: { group: HomeGroup; props: CompactHomeProps; tileActions: TileActions }) {
  const { t } = useI18n();
  const meta = [
    ...group.readings,
    group.unavailableCount === 1
      ? t('compact.home.unavailableOne')
      : group.unavailableCount > 1
        ? t('compact.home.unavailableMany', { count: group.unavailableCount })
        : null,
  ].filter(Boolean).join(' · ');
  const headingId = `cx-group-${group.id}`;

  return (
    <section className="cx-home-group" aria-labelledby={headingId}>
      <SectionHeader
        id={headingId}
        title={group.title}
        meta={meta || undefined}
        action={
          !props.editing.isEditing && group.areaId ? (
            <LinkButton onClick={() => props.onOpenRoom(group.areaId)} ariaLabel={t('compact.home.openRoom', { name: group.title })}>
              {props.isPhone ? null : t('compact.home.open')}
              <ChevronRight size={14} aria-hidden="true" />
            </LinkButton>
          ) : undefined
        }
      />
      {props.editing.isEditing ? (
        <ul className="cx-edit-list">
          {group.tiles.map((tile, index) => (
            <EditRow key={tile.widget.id} tile={tile} index={index} count={group.tiles.length} siblings={group.tiles} editing={props.editing} />
          ))}
        </ul>
      ) : group.tiles.length > 0 ? (
        <TileGrid label={group.title}>
          {group.tiles.map((tile) => (
            <TileFor key={tile.widget.id} tile={tile} props={tileActions} />
          ))}
        </TileGrid>
      ) : null}
    </section>
  );
}
