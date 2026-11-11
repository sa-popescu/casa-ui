// What a media command hands the coordinator, and the check both sets of
// media commands use to compare a reported number with the one asked for.
import type { HaEntityState } from '../../../types/ha';

export type HaCoordinatedCommandArgs = {
  key: string;
  entityId: string;
  domain: string;
  service: string;
  payload?: Record<string, unknown>;
  timeoutMs: number;
  confirmation?: 'entity_state' | 'service_response';
  confirm?: (entity: HaEntityState | undefined) => boolean;
  errorMessage: string;
};

export type RunHaCoordinatedCommand = (args: HaCoordinatedCommandArgs) => Promise<boolean>;

export function almostEqual(value: number | undefined, expected: number | undefined, tolerance = 0.15) {
  return (
    Number.isFinite(value) &&
    Number.isFinite(expected) &&
    Math.abs((value as number) - (expected as number)) <= tolerance
  );
}
