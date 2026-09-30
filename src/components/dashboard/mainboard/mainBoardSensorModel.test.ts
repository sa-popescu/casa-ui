import { describe, expect, it } from 'vitest';
import { extractSensorHistoryValues } from './mainBoardSensorModel';

describe('mainBoardSensorModel', () => {
  it('sorts and downsamples numeric history values', () => {
    expect(
      extractSensorHistoryValues(
        {
          'sensor.temperature': [
            { s: '20', lu: 100 },
            { s: '21', lu: 200 },
            { s: '22', lu: 300 },
          ],
        },
        'sensor.temperature',
        2,
      ),
    ).toEqual([20, 22]);
  });
});
