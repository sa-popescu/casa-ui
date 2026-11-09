/**
 * The value a thin slider of the full player shows while a finger moves it,
 * and the one command it sends when the finger lets go.
 */
import React from 'react';

// A thin slider that follows the finger and sends one command when let go,
// wherever the finger is lifted (it often leaves the thin track).
export function useDraft(value: number, onCommit: (value: number) => void) {
  const [draft, setDraftState] = React.useState<number | null>(null);
  const draftRef = React.useRef<number | null>(null);
  const onCommitRef = React.useRef(onCommit);
  onCommitRef.current = onCommit;
  const commit = React.useCallback(() => {
    const pending = draftRef.current;
    if (pending === null) return;
    draftRef.current = null;
    setDraftState(null);
    onCommitRef.current(pending);
  }, []);
  const setDraft = (next: number) => {
    if (draftRef.current === null) window.addEventListener('pointerup', commit, { once: true });
    draftRef.current = next;
    setDraftState(next);
  };
  React.useEffect(() => () => window.removeEventListener('pointerup', commit), [commit]);
  return { shown: draft ?? value, setDraft, commit };
}
