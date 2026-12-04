import { describe, expect, it } from 'vitest';
import { appendLiveLatencySample, MAX_LIVE_LATENCY_SAMPLES, mergeLatencyHistory } from './latencyHistoryModel';

describe('appendLiveLatencySample', () => {
  it('adds a new reading and skips a repeated one', () => {
    const first = appendLiveLatencySample([], 194);
    expect(first).toEqual([194]);
    expect(appendLiveLatencySample(first, 194)).toBe(first);
    expect(appendLiveLatencySample(first, 120)).toEqual([194, 120]);
  });

  it('keeps only the most recent readings', () => {
    let samples: number[] = [];
    for (let index = 0; index < MAX_LIVE_LATENCY_SAMPLES + 5; index += 1) {
      samples = appendLiveLatencySample(samples, index + 1);
    }
    expect(samples).toHaveLength(MAX_LIVE_LATENCY_SAMPLES);
    expect(samples[samples.length - 1]).toBe(MAX_LIVE_LATENCY_SAMPLES + 5);
  });
});

describe('mergeLatencyHistory', () => {
  it('draws a line from live readings when Home Assistant recorded none', () => {
    expect(mergeLatencyHistory([], [194, 120])).toEqual([194, 120]);
  });

  it('does not repeat the reading the recorded history ends with', () => {
    expect(mergeLatencyHistory([30, 40, 194], [194, 120])).toEqual([30, 40, 194, 120]);
  });

  it('keeps the recorded history when nothing arrived live', () => {
    expect(mergeLatencyHistory([30, 40], [])).toEqual([30, 40]);
  });
});
