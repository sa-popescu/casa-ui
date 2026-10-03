import { describe, expect, it } from 'vitest';
import { classifyLiveHealth, mseBufferLatencyMs, readWebrtcStats, STALL_AFTER_MS } from './liveStreamHealth';

describe('classifyLiveHealth', () => {
  it('is connecting until the first frame', () => {
    expect(classifyLiveHealth({ sinceLastFrameMs: null })).toEqual({ state: 'connecting' });
  });

  it('is live while frames keep arriving', () => {
    expect(classifyLiveHealth({ sinceLastFrameMs: STALL_AFTER_MS - 1 })).toEqual({ state: 'live' });
  });

  it('is stalled, with the seconds, once frames stop', () => {
    expect(classifyLiveHealth({ sinceLastFrameMs: 7400 })).toEqual({ state: 'stalled', stalledSeconds: 7 });
  });
});

describe('readWebrtcStats', () => {
  it('adds half the round trip to the jitter buffer delay', () => {
    const read = readWebrtcStats([
      { type: 'inbound-rtp', kind: 'video', framesDecoded: 900, jitterBufferDelay: 12, jitterBufferEmittedCount: 100 },
      { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.04 },
      { type: 'inbound-rtp', kind: 'audio', jitterBufferDelay: 99, jitterBufferEmittedCount: 1 },
    ]);
    expect(read).toEqual({ latencyMs: 140, framesDecoded: 900 });
  });

  it('has no latency without a usable report', () => {
    expect(readWebrtcStats([{ type: 'candidate-pair', state: 'failed', currentRoundTripTime: 1 }]).latencyMs).toBeUndefined();
  });
});

describe('mseBufferLatencyMs', () => {
  const buffered = (end: number | null) =>
    ({ length: end === null ? 0 : 1, start: () => 0, end: () => end ?? 0 }) as unknown as TimeRanges;

  it('is the distance to the newest buffered frame', () => {
    expect(mseBufferLatencyMs({ buffered: buffered(10.8), currentTime: 10 })).toBe(800);
  });

  it('is unknown with nothing buffered', () => {
    expect(mseBufferLatencyMs({ buffered: buffered(null), currentTime: 10 })).toBeUndefined();
  });
});
