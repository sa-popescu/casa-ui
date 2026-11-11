// How a group on a device's page sends a command to that device.

export type CommandSender = (fields: Record<string, unknown>) => void;
