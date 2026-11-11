// What happened to the last tap, put onto the tile: sent and waiting, slow to
// answer, or failed.
import type { HaEntityState } from '../../../types/ha';
import { readCommandFeedback } from '../../../components/dashboard/mainboard/commandFeedbackModel';
import type { TilePresentation, Translate } from './tileModelTypes';

// A failure stays on the tile this long; the device's own state takes over after.
const FAILED_COMMAND_VISIBLE_MS = 60_000;

export function withCommandFeedback(
  presentation: TilePresentation,
  entity: HaEntityState | undefined,
  t: Translate,
  now: number,
): TilePresentation {
  const feedback = readCommandFeedback(entity?.rawAttributes);
  if (!feedback || presentation.unavailable) return presentation;
  if (feedback.state === 'pending') {
    return feedback.slow
      ? { ...presentation, command: 'slow', status: t('compact.command.slow') }
      : { ...presentation, command: 'pending' };
  }
  if (feedback.state === 'failed' && now - feedback.updatedAt < FAILED_COMMAND_VISIBLE_MS) {
    const status =
      feedback.failure === 'connection'
        ? t('compact.command.failedConnection')
        : feedback.failure === 'service_error'
          ? t('compact.command.failedService')
          : t('compact.command.failedUnconfirmed');
    return { ...presentation, command: 'failed', status, tone: 'warning' };
  }
  return presentation;
}
