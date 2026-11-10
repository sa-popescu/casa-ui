// How a generated room section and its cards are told apart from the ones
// people made: their ids, and the width the generator gives a section.
import { ROOT_CANVAS_COLS, type DashboardSection, type WidgetKind } from '../../types/dashboardModels';

/** Every section the generator writes carries this prefix; it is how a later run finds its own work. */
export const GENERATED_SECTION_ID_PREFIX = 'section-generated-';

export function isGeneratedSectionId(sectionId: string): boolean {
  return sectionId.startsWith(GENERATED_SECTION_ID_PREFIX);
}

/**
 * Generated rooms sit two to a row on a wide canvas and one to a row on a
 * narrow one, so every room section on Home has the same width.
 */
export const GENERATED_SECTION_COLUMNS = ROOT_CANVAS_COLS / 2;
const GENERATED_SECTION_TWO_UP_MIN_COLS = 8;

/** The width a generated room section takes on a canvas of `cols` columns. */
export function resolveGeneratedSectionColumns(cols: number): number {
  const safeCols = Math.max(1, Math.round(cols));
  return safeCols >= GENERATED_SECTION_TWO_UP_MIN_COLS ? Math.floor(safeCols / 2) : safeCols;
}

/**
 * True while a section still has the width the generator gave it. Once someone
 * sets its columns by hand, their choice is kept.
 */
export function usesGeneratedSectionSpan(
  section: Pick<DashboardSection, 'id' | 'kind' | 'stackColumns' | 'stackColumnsMode'>,
): boolean {
  return (
    section.kind === 'stack-grid' &&
    isGeneratedSectionId(section.id) &&
    section.stackColumnsMode === 'manual' &&
    section.stackColumns === GENERATED_SECTION_COLUMNS
  );
}

/**
 * Derived from the area and the entity, never from a counter, so rebuilding the
 * same home yields the same ids. The kind stays in front, as the catalog's own
 * ids do.
 */
export function generatedWidgetId(kind: WidgetKind, areaId: string, entityId: string): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  return `${kind}.generated_${slug(areaId)}__${slug(entityId)}`;
}
