/**
 * The queue behind the compact toasts. Pure functions over a small state, so
 * the rules (how many show, which repeat is dropped, which toast replaces
 * which) are tested without a DOM or timers.
 */

export type ToastTone = 'info' | 'success' | 'failure';

export type ToastDraft = {
  tone: ToastTone;
  title: string;
  message?: string;
  // Same key and outcome inside TOAST_DEDUPE_MS: the second one is dropped.
  dedupeKey: string;
  // A toast with a group replaces the earlier one of that group, e.g. "back
  // online" takes the place of "connection lost".
  group?: string;
  // The device the toast is about, for "Open".
  entityId?: string;
  // One more thing the toast offers, e.g. "Undo" after "all lights off".
  // Choosing it runs `run` and closes the toast.
  action?: { label: string; run: () => void };
};

export type ToastItem = ToastDraft & {
  id: string;
  createdAt: number;
};

export type ToastQueueState = {
  items: ToastItem[];
  // dedupeKey -> when a toast with that key was last queued.
  recent: Record<string, number>;
  sequence: number;
};

export const TOAST_MAX_VISIBLE = 2;
// Visible plus waiting. Beyond this the oldest waiting toast is dropped: the
// inbox and the tiles still hold everything, the toast is only the heads-up.
export const TOAST_MAX_QUEUED = 4;
export const TOAST_DURATION_MS = 6000;
export const TOAST_DEDUPE_MS = 5000;

export const EMPTY_TOAST_QUEUE: ToastQueueState = { items: [], recent: {}, sequence: 0 };

function pruneRecent(recent: Record<string, number>, now: number) {
  const next: Record<string, number> = {};
  Object.entries(recent).forEach(([key, at]) => {
    if (now - at < TOAST_DEDUPE_MS) next[key] = at;
  });
  return next;
}

export function enqueueToast(state: ToastQueueState, draft: ToastDraft, now: number): ToastQueueState {
  const recent = pruneRecent(state.recent, now);
  if (recent[draft.dedupeKey] !== undefined) {
    return { ...state, recent };
  }

  const sequence = state.sequence + 1;
  const item: ToastItem = { ...draft, id: `toast-${sequence}`, createdAt: now };
  // A toast still on screen for the same key or group gives way to the newer
  // one rather than stacking a near duplicate under it.
  let items = state.items.filter(
    (existing) =>
      existing.dedupeKey !== draft.dedupeKey && (draft.group === undefined || existing.group !== draft.group),
  );
  items = [...items, item];
  while (items.length > TOAST_MAX_QUEUED) {
    // The oldest waiting toast goes; the ones on screen finish their time.
    items = [...items.slice(0, TOAST_MAX_VISIBLE), ...items.slice(TOAST_MAX_VISIBLE + 1)];
  }

  return { items, recent: { ...recent, [draft.dedupeKey]: now }, sequence };
}

export function dismissToast(state: ToastQueueState, id: string): ToastQueueState {
  if (!state.items.some((item) => item.id === id)) return state;
  return { ...state, items: state.items.filter((item) => item.id !== id) };
}

// Removes a group's toast without showing another, e.g. the connection came
// back before anyone was told it had gone.
export function dismissToastGroup(state: ToastQueueState, group: string): ToastQueueState {
  if (!state.items.some((item) => item.group === group)) return state;
  return { ...state, items: state.items.filter((item) => item.group !== group) };
}

export function visibleToasts(state: ToastQueueState): ToastItem[] {
  return state.items.slice(0, TOAST_MAX_VISIBLE);
}
