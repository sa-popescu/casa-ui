// Finds the element a guided setup step points at, measures it, and tells
// whether two measurements are the same.

import type { TargetSnapshot } from './guidedSetupTypes';

export function findVisibleTarget(selector: string) {
  try {
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).find((element) => {
      if (element.closest('[aria-hidden="true"]')) return false;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity || 1) > 0 &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < window.innerWidth &&
        rect.top < window.innerHeight
      );
    }) ?? null;
  } catch {
    return null;
  }
}

export function findScrollableTarget(selector: string) {
  try {
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).find((element) => {
      if (element.closest('[aria-hidden="true"]')) return false;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity || 1) > 0 &&
        rect.width > 0 &&
        rect.height > 0
      );
    }) ?? null;
  } catch {
    return null;
  }
}

export function readTargetSnapshot(element: HTMLElement): TargetSnapshot {
  const rect = element.getBoundingClientRect();
  return {
    element,
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    borderRadius: window.getComputedStyle(element).borderRadius || '1rem',
  };
}

export function sameSnapshot(previous: TargetSnapshot | null, next: TargetSnapshot | null) {
  if (!previous || !next) return previous === next;
  return (
    previous.element === next.element &&
    Math.abs(previous.top - next.top) < 0.5 &&
    Math.abs(previous.left - next.left) < 0.5 &&
    Math.abs(previous.width - next.width) < 0.5 &&
    Math.abs(previous.height - next.height) < 0.5 &&
    previous.borderRadius === next.borderRadius
  );
}
