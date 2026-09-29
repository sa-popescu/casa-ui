// When Ctrl+K (Cmd+K on a Mac) may open the Home search.

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week']);

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type);
}

export function isSearchShortcut(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k';
}

type ShortcutContext = {
  isEditing: boolean;
  // Home's own element, to tell whether something covers it.
  home: HTMLElement | null;
};

// Not while the layout is being edited, not from a text field (where Ctrl+K
// edits text on a Mac), and not while something else holds the screen: a
// sheet or dialog, or the baby monitor over an inert app.
export function shouldOpenSearchFromShortcut(event: KeyboardEvent, context: ShortcutContext) {
  if (!isSearchShortcut(event) || event.defaultPrevented) return false;
  if (context.isEditing || isEditableTarget(event.target)) return false;
  if (context.home?.closest('[inert]')) return false;
  const doc = context.home?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
  return !doc?.querySelector('[aria-modal="true"]');
}
