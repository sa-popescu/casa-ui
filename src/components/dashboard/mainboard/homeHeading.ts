import type { useI18n } from '../../../i18n/I18nProvider';
import { GENERATED_SECTION_ID_PREFIX } from '../../../services/generator/generatedSections';
import type { PropertyFloorInput, RoomProperty } from '../../../services/roomProperties';
import type { DashboardSection } from '../../../types/dashboardModels';

type Translate = ReturnType<typeof useI18n>['t'];

/**
 * "Lalelelor 12" with "Etaj 9 · 6 camere": the home this dashboard was generated
 * for, as the Rooms page groups floors into homes, and its rooms on Home.
 */
export function resolveHomeHeading({
  property,
  floors,
  sections,
  t,
}: {
  property: RoomProperty | null | undefined;
  floors: PropertyFloorInput[];
  sections: DashboardSection[];
  t: Translate;
}) {
  const roomCount = sections.filter((section) => section.id.startsWith(GENERATED_SECTION_ID_PREFIX)).length;
  const floorNames = property
    ? floors.filter((floor) => property.floorIds.includes(floor.floor_id)).map((floor) => floor.name)
    : [];
  const title = property?.name ?? floorNames[0] ?? t('compact.nav.brandTitle');
  const floorsLabel = floorNames
    .map((name) => (name.startsWith(title) ? name.slice(title.length).replace(/^[\s\-–—|/:]+/, '') : name))
    .filter((name) => name && name !== title)
    .join(', ');
  const roomsLabel = roomCount === 1 ? t('compact.nav.roomsOne') : t('compact.nav.roomsMany', { count: roomCount });
  return {
    title,
    subtitle: [floorsLabel, roomCount > 0 ? roomsLabel : null].filter(Boolean).join(' · '),
    // Where the place is, for Home's header.
    placeLabel: [property?.name ?? null, floorsLabel || null].filter(Boolean).join(' · '),
  };
}
