/**
 * The commands every control of the Media page sends through (the coordinated
 * transport's media commands, as `useMediaEntityCommands` returns them), and
 * the props a player's control is given.
 */
import type { useMediaEntityCommands } from '../../components/dashboard/mainboard/useMediaCommands';
import type { MediaSurfaceGroup } from './surface/mediaSurfaceGroup';

export type MediaCommands = ReturnType<typeof useMediaEntityCommands>;

/** A control of one player: the player, its commands, and whether they are off. */
export type MediaControlProps = {
  group: MediaSurfaceGroup;
  commands: MediaCommands;
  disabled: boolean;
};
