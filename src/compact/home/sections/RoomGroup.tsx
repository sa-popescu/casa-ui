// One room on Home: its header with the readings, then its tiles, or its
// edit rows while the layout is edited. On a phone the room is folded to its
// header (name, readings, how much is on) and a tap unfolds its tiles, so the
// whole house fits in a screen or two.
import { ChevronDown, ChevronRight } from 'lucide-react';
import { LinkButton, SectionHeader, TileGrid } from '../../../components/compact';
import { useI18n } from '../../../i18n/I18nProvider';
import type { CompactHomeProps, TileActions } from '../compactHomeTypes';
import type { HomeGroup } from '../homeViewModel';
import { EditRow } from './EditRow';
import { TileFor } from './TileFor';
import { useRoomOpen } from './openRooms';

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

  if (props.isPhone && !props.editing.isEditing && group.tiles.length > 0) {
    return <FoldedRoomGroup group={group} props={props} tileActions={tileActions} meta={meta} headingId={headingId} />;
  }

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

// A phone's room: one row that unfolds. The row says what matters without
// opening it: the readings and how many devices are on.
function FoldedRoomGroup({
  group,
  props,
  tileActions,
  meta,
  headingId,
}: {
  group: HomeGroup;
  props: CompactHomeProps;
  tileActions: TileActions;
  meta: string;
  headingId: string;
}) {
  const { t } = useI18n();
  const [open, toggle] = useRoomOpen(group.id);
  const bodyId = `${headingId}-tiles`;
  const onCount = group.tiles.filter((tile) => tile.presentation.isOn && !tile.presentation.unavailable).length;

  return (
    <section className="cx-home-group cx-room-fold" data-open={open || undefined} aria-labelledby={headingId}>
      <h2 className="cx-room-fold__heading">
        <button type="button" className="cx-room-fold__toggle" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
          <span id={headingId} className="cx-room-fold__title">{group.title}</span>
          {meta ? <span className="cx-room-fold__meta">{meta}</span> : null}
          {onCount > 0 ? <span className="cx-room-fold__on">{t('compact.home.roomOn', { count: onCount })}</span> : null}
          <ChevronDown className="cx-room-fold__chevron" size={18} aria-hidden="true" />
        </button>
      </h2>
      {open ? (
        <div id={bodyId} className="cx-room-fold__body">
          <TileGrid label={group.title}>
            {group.tiles.map((tile) => (
              <TileFor key={tile.widget.id} tile={tile} props={tileActions} />
            ))}
          </TileGrid>
          {group.areaId ? (
            <div className="cx-room-fold__footer">
              <LinkButton onClick={() => props.onOpenRoom(group.areaId)} ariaLabel={t('compact.home.openRoom', { name: group.title })}>
                {t('compact.home.roomPage')}
                <ChevronRight size={14} aria-hidden="true" />
              </LinkButton>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
