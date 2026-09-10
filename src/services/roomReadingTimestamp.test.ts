import { describe, expect, it } from 'vitest';
import { parseReadingTimestamp } from './roomReadings';

describe('parseReadingTimestamp', () => {
  it('reads the ISO 8601 form Home Assistant uses for timestamp sensors', () => {
    expect(parseReadingTimestamp('2026-09-10T01:13:54+00:00')).toBe(Date.UTC(2026, 8, 10, 1, 13, 54));
    expect(parseReadingTimestamp('2026-09-10T01:13:54.123Z')).toBe(Date.UTC(2026, 8, 10, 1, 13, 54, 123));
    expect(parseReadingTimestamp('2026-09-10T04:13+03:00')).toBe(Date.UTC(2026, 8, 10, 1, 13));
  });

  it('leaves ordinary text alone', () => {
    expect(parseReadingTimestamp('Idle')).toBeNull();
    expect(parseReadingTimestamp('Bluemouse')).toBeNull();
    // A date without a time or a zone is not what a timestamp sensor sends.
    expect(parseReadingTimestamp('2026-09-10')).toBeNull();
    expect(parseReadingTimestamp('2026-09-10T01:13:54')).toBeNull();
    expect(parseReadingTimestamp(null)).toBeNull();
  });
});
