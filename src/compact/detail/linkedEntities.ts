import type { Widget } from '../../types/dashboardModels';

// Linked controls: entities a card shows in its device's detail, from any
// device. The builder stored them as the card's small widgets; the detail
// draws them the way it draws a device's own switches, readings and settings.
const LINKABLE_DOMAINS = new Set([
  'switch',
  'input_boolean',
  'light',
  'fan',
  'sensor',
  'binary_sensor',
  'select',
  'input_select',
  'number',
  'input_number',
  'button',
  'input_button',
]);

export function isLinkableEntity(entityId: string) {
  return LINKABLE_DOMAINS.has(entityId.split('.')[0] ?? '');
}

// The entities a card has linked to its detail, in the order they were added.
export function linkedEntityIds(widget: Widget): string[] {
  const ids: string[] = [];
  (widget.widgets ?? []).forEach((micro) => {
    const entityId = micro.entity?.trim();
    if (entityId && isLinkableEntity(entityId) && entityId !== widget.entityId && !ids.includes(entityId)) ids.push(entityId);
  });
  return ids;
}
