// Text helpers for matching entity ids and names: trimming, accent-free
// normalising, and the whole-word matcher the classifiers share.

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Lowercase, accent-free words separated by single spaces, so "Descărcare",
 * "Load (1m)" and "load_1m" all compare the same way.
 */
export function normalizeSensorText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

/** Word matcher over the id and the friendly name, whole words only. */
export type Words = {
  has: (...phrases: string[]) => boolean;
  contains: (...fragments: string[]) => boolean;
};

export function buildWords(objectId: string, friendlyName: string): Words {
  const padded = ` ${normalizeSensorText(objectId)} ${normalizeSensorText(friendlyName)} `;
  return {
    has: (...phrases) => phrases.some((phrase) => padded.includes(` ${phrase} `)),
    contains: (...fragments) => fragments.some((fragment) => padded.includes(fragment)),
  };
}
