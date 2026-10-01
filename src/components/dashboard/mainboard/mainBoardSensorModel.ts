import {
  toFiniteNumber,
  toHistoryTimestampMs,
} from './mainBoardValueUtils';
import { isRecord } from '../../../utils/values';

export const SENSOR_HISTORY_WINDOW_HOURS = 24;
export const SENSOR_HISTORY_MAX_POINTS = 24;

function downsampleNumberSeries(values: number[], maxPoints: number) {
  const safeMax = Math.max(1, Math.round(maxPoints));
  if (values.length <= safeMax) {
    return values;
  }
  const sampled: number[] = [];
  const usedIndices = new Set<number>();
  for (let index = 0; index < safeMax; index += 1) {
    const nextIndex = Math.round((index * (values.length - 1)) / (safeMax - 1));
    const value = values[nextIndex];
    // With one point allowed the index is 0 / 0, NaN: nothing is taken here and
    // the fallback below keeps the latest value (it used to push undefined).
    if (value === undefined || usedIndices.has(nextIndex)) {
      continue;
    }
    usedIndices.add(nextIndex);
    sampled.push(value);
  }
  return sampled.length === 0 ? values.slice(-safeMax) : sampled;
}

export function extractSensorHistoryValues(
  payload: unknown,
  entityId: string,
  maxPoints = SENSOR_HISTORY_MAX_POINTS,
) {
  const normalizedEntityId = entityId.trim();
  if (!normalizedEntityId) {
    return [];
  }

  const historyEntries: Record<string, unknown>[] = [];
  const tryCollectEntries = (candidate: unknown) => {
    if (!Array.isArray(candidate)) {
      return;
    }
    candidate.forEach((entry) => {
      if (isRecord(entry)) {
        historyEntries.push(entry);
      }
    });
  };

  if (isRecord(payload)) {
    tryCollectEntries(payload[normalizedEntityId]);
    if (historyEntries.length === 0) {
      const entityValues = Object.values(payload);
      if (entityValues.length === 1) {
        tryCollectEntries(entityValues[0]);
      }
    }
  } else if (Array.isArray(payload)) {
    if (payload.length > 0 && Array.isArray(payload[0])) {
      tryCollectEntries(payload[0]);
    } else {
      tryCollectEntries(payload);
    }
  }

  const points = historyEntries
    .map((entry, fallbackIndex) => {
      const value = toFiniteNumber(entry.s ?? entry.state);
      if (!Number.isFinite(value)) {
        return null;
      }
      const timestampMs =
        toHistoryTimestampMs(
          entry.lu ??
            entry.last_updated ??
            entry.last_updated_ts ??
            entry.lc ??
            entry.last_changed ??
            entry.last_changed_ts,
        ) ?? fallbackIndex;
      return { value: value as number, timestampMs };
    })
    .filter((point): point is { value: number; timestampMs: number } => point !== null)
    .sort((left, right) => left.timestampMs - right.timestampMs);

  return points.length === 0
    ? []
    : downsampleNumberSeries(
        points.map((point) => point.value),
        maxPoints,
      );
}

export function sameNumberSeries(left: number[] | undefined, right: number[] | undefined) {
  if (!left && !right) {
    return true;
  }
  if (!left || !right || left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => value === right[index]);
}
