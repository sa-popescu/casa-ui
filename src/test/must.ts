// Test helpers for values the compiler types as possibly undefined (an array
// index, a record lookup, a mock call) that the test expects to be there. They
// fail the test right at the lookup with a message naming what was missing,
// instead of a TypeError further down or a `!` that hides the assumption.

/** Returns the value, or fails the test when it is undefined or null. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === undefined || value === null) {
    throw new Error(`Expected ${what} to be present, got ${String(value)}`);
  }
  return value;
}

/**
 * The item at `index` of an array, a NodeList or a mock's `calls`, or fails the
 * test when the list is shorter. A negative index counts from the end.
 */
export function at<T>(items: ArrayLike<T> | null | undefined, index: number): T {
  const list = must(items, 'a list');
  const position = index < 0 ? list.length + index : index;
  if (position < 0 || position >= list.length) {
    throw new Error(`Expected an item at index ${index}, the list has ${list.length}`);
  }
  // The bounds check above is what makes this item certain.
  return list[position] as T;
}
