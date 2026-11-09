// Small text and list helpers the Rooms page uses everywhere: names typed in
// its forms, entity ids turned into readable words, and lists kept unique.

export function parseDelimitedList(value: string) {
  return value
    .split(/[,;\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

export function trimToNull(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseOptionalInteger(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : undefined;
}

export function toTitleCase(value: string) {
  return value
    .split('_')
    .map((token) => (token ? `${token.charAt(0).toUpperCase()}${token.slice(1)}` : token))
    .join(' ');
}

export function normalizeRoomName(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

export function formatGroupTitle(value: string) {
  const normalized = value.trim();
  return normalized ? `${normalized.charAt(0).toLocaleUpperCase()}${normalized.slice(1)}` : normalized;
}
