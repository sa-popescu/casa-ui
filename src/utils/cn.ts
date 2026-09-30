import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Joins class names (falsy ones are skipped) and lets the later Tailwind
 * utility win when two conflict: cn('p-2', isWide && 'p-4') gives 'p-4'.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
