// What a refused request of the screen agent means, read from its error text.

const errorText = (error: unknown) => (error instanceof Error ? error.message : typeof error === 'string' ? error : '');
// An older integration or panel file does not know the command.
export const isOutdated = (error: unknown) => /unknown command|not allowed/i.test(errorText(error));
export const isUnknownDevice = (error: unknown) => /not registered/i.test(errorText(error));
