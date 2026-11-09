/**
 * The one player the page shows in large, with what can be done from there:
 * where it sounds, the music of another player brought here by name, what to
 * play while it rests, and its queue.
 */
import type { MediaCommands } from '../mediaCommands';
import { PlayerCard } from '../card/PlayerCard';
import type { MediaSurfaceGroup } from '../surface/mediaSurfaceGroup';
import { MoveHereButton } from './MoveHereButton';
import { PlaysOnLine } from './PlaysOnLine';
import { QueueButton } from './QueueButton';
import { RestingActions } from './RestingActions';

type ShownPlayerCardProps = {
  group: MediaSurfaceGroup;
  /** This device's own player, named "This device" wherever it shows. */
  thisDeviceGroup: MediaSurfaceGroup | undefined;
  commands: MediaCommands;
  disabled: boolean;
  /** Opens a player's detail sheet: its room and speaker groups are changed there. */
  onOpen?: (entityId: string) => void;
  /** Goes to another page of the dashboard: the library tab, the Radio page. */
  onNavigate?: (route: string) => void;
  /** The player whose music could come here; offered only with `onMoveHere`. */
  moveSource?: MediaSurfaceGroup;
  onMoveHere?: () => void;
  /** Plays the recent tracks again, for a Music Assistant player. */
  onPlayRecent?: () => void;
  /** Opens the queue, for a Music Assistant player. */
  onOpenQueue?: () => void;
};

export function ShownPlayerCard({
  group,
  thisDeviceGroup,
  commands,
  disabled,
  onOpen,
  onNavigate,
  moveSource,
  onMoveHere,
  onPlayRecent,
  onOpenQueue,
}: ShownPlayerCardProps) {
  return (
    <PlayerCard
      group={group}
      variant="hero"
      commands={commands}
      disabled={disabled}
      onOpen={onOpen}
      where={<PlaysOnLine group={group} isThisDevice={group === thisDeviceGroup} />}
      moveAction={
        moveSource && onMoveHere ? (
          <MoveHereButton source={moveSource} isThisDevice={moveSource === thisDeviceGroup} disabled={disabled} onMove={onMoveHere} />
        ) : null
      }
      restingActions={
        onNavigate ? <RestingActions disabled={disabled} onNavigate={onNavigate} onPlayRecent={onPlayRecent} /> : null
      }
      queueAction={onOpenQueue ? <QueueButton onOpen={onOpenQueue} /> : null}
    />
  );
}
