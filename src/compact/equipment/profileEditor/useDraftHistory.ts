import { useCallback, useRef, useState } from 'react';

/**
 * A draft with its history, for Undo and Redo while editing. Changes made in
 * quick succession (typing a name) count as one step. `reset` starts over
 * from a value that is not an edit (what was loaded, what was discarded to).
 */

const MAX_STEPS = 50;
const SAME_STEP_MS = 700;

type History<T> = { past: T[]; present: T | null; future: T[] };

export function useDraftHistory<T>() {
  const [history, setHistory] = useState<History<T>>({ past: [], present: null, future: [] });
  const lastEditAt = useRef(0);

  const reset = useCallback((value: T | null) => {
    lastEditAt.current = 0;
    setHistory({ past: [], present: value, future: [] });
  }, []);

  const edit = useCallback((value: T) => {
    const now = Date.now();
    const sameStep = now - lastEditAt.current < SAME_STEP_MS;
    lastEditAt.current = now;
    setHistory((current) => {
      if (current.present === null) return { past: [], present: value, future: [] };
      const past = sameStep && current.past.length > 0 ? current.past : [...current.past, current.present].slice(-MAX_STEPS);
      return { past, present: value, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    lastEditAt.current = 0;
    setHistory((current) => {
      const previous = current.past[current.past.length - 1];
      if (previous === undefined || current.present === null) return current;
      return { past: current.past.slice(0, -1), present: previous, future: [current.present, ...current.future] };
    });
  }, []);

  const redo = useCallback(() => {
    lastEditAt.current = 0;
    setHistory((current) => {
      const next = current.future[0];
      if (next === undefined || current.present === null) return current;
      return { past: [...current.past, current.present], present: next, future: current.future.slice(1) };
    });
  }, []);

  return { draft: history.present, reset, edit, undo, redo, canUndo: history.past.length > 0, canRedo: history.future.length > 0 };
}
