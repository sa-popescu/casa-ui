/**
 * The text of a failure as the page shows it: what the error says, or the
 * given fallback when it says nothing.
 */

export function toErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return fallback;
}
