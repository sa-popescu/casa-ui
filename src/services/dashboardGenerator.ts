import type { DashboardSection, Widget } from '../types/dashboardModels';
import { collectAreaCandidates, selectAreas } from './generator/areaCandidates';
import { GENERATED_SECTION_COLUMNS, GENERATED_SECTION_ID_PREFIX, generatedWidgetId } from './generator/generatedSections';
import { CARD_SIZE_BY_KIND } from './generator/generatorTables';
import type { DashboardGeneratorInput, DashboardGeneratorPlan, GeneratedRoom } from './generator/generatorTypes';
import { packCards } from './generator/packCards';
import { MAX_CARDS_PER_ROOM, MAX_READING_CARDS_PER_ROOM } from './generator/roomLimits';
import type { HaEntityRegistryEntry } from './haRegistryPresentation';

/**
 * Builds a first dashboard out of the registries Home Assistant already holds.
 *
 * The premise: a home that has been organised in Home Assistant — areas on
 * floors, devices in areas — has already described itself, and asking the owner
 * to describe it a second time by dragging cards onto an empty canvas is the
 * work a premium dashboard is bought to avoid.
 *
 * Everything below is derived from the registries and the live state map. It
 * invents nothing: no placeholder reading, no demo entity, no card for an
 * entity that is not currently in the state machine. A room with nothing worth
 * a card gets no section, and the caller is told which rooms those were.
 *
 * ## The three rules that shape the result
 *
 * 1. **One card per device, from the domain that device is for.** A Tapo camera
 *    registers three `camera` entities (HD stream, SD stream, SD direct), a
 *    floodlight `light`, a `siren` and two `switch`es. Nine cards for one
 *    camera is not a dashboard. So a device contributes one card, for its
 *    highest-ranked domain, and its accessories are suppressed — with a single
 *    deliberate exception, the lamp on a ceiling fan, which is a separate thing
 *    people reach for.
 * 2. **Controls before readings.** A room with three lights and eight
 *    diagnostic sensors is a lighting room. Readings are capped and only
 *    admitted when their device class is one a person reads off a wall:
 *    temperature, humidity, motion, a door. A router's packet counter is not a
 *    card.
 * 3. **Only what exists.** Every candidate must be enabled, un-hidden, carry no
 *    `entity_category`, belong to a device that is not `entry_type: "service"`,
 *    and be present in the state map. The registry keeps rows for entities that
 *    are disabled and therefore have no state at all; those must never reach a
 *    card. An entity Home Assistant reports as unavailable is left out too, and
 *    counted, so the caller can say how many were held back instead of opening
 *    the page on a row of "unavailable" badges. It still counts towards what its
 *    device is *for*: an offline camera must not promote its privacy switch to
 *    stand in for it.
 *
 * This file lays the rooms out. The rules themselves are in `./generator`:
 * the tables, the judging of one entity, the candidates of an area, the
 * thinning of a room's controls, the packing of cards and the section ids.
 */

export function generateDashboardPlan(
  input: DashboardGeneratorInput,
): DashboardGeneratorPlan {
  const deviceById = new Map(input.devices.map((device) => [device.id, device]));
  const entitiesByArea = new Map<string, HaEntityRegistryEntry[]>();
  for (const entity of input.entities) {
    const areaId =
      entity.areaId ?? (entity.deviceId ? deviceById.get(entity.deviceId)?.areaId : undefined);
    if (!areaId) continue;
    const bucket = entitiesByArea.get(areaId);
    if (bucket) bucket.push(entity);
    else entitiesByArea.set(areaId, [entity]);
  }

  const sections: DashboardSection[] = [];
  const widgets: Widget[] = [];
  const rooms: GeneratedRoom[] = [];
  const emptyAreaNames: string[] = [];
  // Two columns of rooms. Each new room goes under the shorter column.
  const columnBottoms: [number, number] = [0, 0];
  let skippedUnavailableCount = 0;

  for (const area of selectAreas(input.areas, input.allowedAreaIds)) {
    const { controls, readings, unavailableCount } = collectAreaCandidates(
      area.area_id,
      entitiesByArea,
      deviceById,
      input.states,
    );
    skippedUnavailableCount += unavailableCount;

    const chosen = [
      ...controls.slice(0, MAX_CARDS_PER_ROOM),
      ...readings.slice(
        0,
        Math.min(
          MAX_READING_CARDS_PER_ROOM,
          Math.max(0, MAX_CARDS_PER_ROOM - Math.min(controls.length, MAX_CARDS_PER_ROOM)),
        ),
      ),
    ];

    if (chosen.length === 0) {
      // No card is the honest answer for a room whose only entities are
      // disabled, diagnostic, or belong to an integration rather than to the
      // room. It is named in the summary so the omission is visible.
      emptyAreaNames.push(area.name);
      continue;
    }

    const sectionId = `${GENERATED_SECTION_ID_PREFIX}${area.area_id}`;
    const cards = chosen.map((candidate) => {
      const size = CARD_SIZE_BY_KIND[candidate.kind];
      return {
        id: generatedWidgetId(candidate.kind, area.area_id, candidate.entity.entityId),
        candidate,
        w: size.w,
        h: size.h,
      };
    });
    const packed = packCards(cards, GENERATED_SECTION_COLUMNS);

    const sectionRows = packed.rows + 1;
    const column = columnBottoms[0] <= columnBottoms[1] ? 0 : 1;
    sections.push({
      id: sectionId,
      kind: 'stack-grid',
      layout: {
        i: sectionId,
        x: column * GENERATED_SECTION_COLUMNS,
        y: columnBottoms[column],
        w: GENERATED_SECTION_COLUMNS,
        h: sectionRows,
      },
      title: area.name,
      stackColumns: GENERATED_SECTION_COLUMNS,
      stackColumnsMode: 'manual',
      stackShowBackground: true,
      stackShowBorder: true,
      stackShowHeader: true,
      stackUseFavoritesGrid: false,
    });
    columnBottoms[column] += sectionRows;

    for (const card of cards) {
      widgets.push({
        id: card.id,
        kind: card.candidate.kind,
        title: card.candidate.title,
        entityId: card.candidate.entity.entityId,
        isFavorite: false,
        placementPolicy: 'manual',
        parentSectionId: sectionId,
        // The live state at generation time. From the first render on, the
        // cards read the state map themselves.
        status: input.states[card.candidate.entity.entityId]?.state ?? '',
        isOn: input.states[card.candidate.entity.entityId]?.state === 'on',
        layout: packed.layouts.get(card.id) ?? {
          i: card.id,
          x: 0,
          y: 0,
          w: card.w,
          h: card.h,
        },
      });
    }

    rooms.push({
      areaId: area.area_id,
      name: area.name,
      sectionId,
      cardCount: cards.length,
      kinds: [...new Set(cards.map((card) => card.candidate.kind))],
    });
  }

  return {
    sections,
    widgets,
    rooms,
    emptyAreaNames,
    cardCount: widgets.length,
    skippedUnavailableCount,
  };
}
