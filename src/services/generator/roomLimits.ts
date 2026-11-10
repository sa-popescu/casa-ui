// How many cards a generated room holds at most, by what they are.

/** A room is a glance, not an inventory. Beyond this the user curates. */
export const MAX_CARDS_PER_ROOM = 8;
/** Controls are the point; readings ride along. */
export const MAX_READING_CARDS_PER_ROOM = 2;
/**
 * Scenes, scripts and buttons a room shows at most. A room with a dozen
 * scripts assigned to it is a list for the automations page, not for Home.
 */
export const MAX_ACTION_CARDS_PER_ROOM = 4;
