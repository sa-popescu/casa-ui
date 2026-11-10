// The types the parts of the screen agent share: what it offers to the pages
// and how its parts ask Home Assistant.
import type { RefObject } from 'react';
import type { DeviceInfo } from '../../../services/deviceProtocol';
import type { DashboardHaApiCaller } from '../../../services/haDashboardConfigurationRepository';

export type DeviceAgentValue = {
  // False when the integration or the panel file is older than the commands.
  available: boolean;
  enabled: boolean;
  name: string;
  deviceId: string;
  // As Home Assistant knows this device, once registered.
  info: DeviceInfo | null;
  /** Opts in and registers; false when it did not work. */
  enable: () => Promise<boolean>;
  disable: () => void;
  rename: (name: string) => void;
  /** Makes this device a Music Assistant player; its entity id, or null. */
  linkMusic: () => Promise<string | null>;
  /** Sets the volume of a device's media player, 0 to 1. */
  setVolume: (entityId: string, level: number) => void;
  setMuted: (entityId: string, muted: boolean) => void;
  /** Pauses, resumes or stops what a device's media player plays. */
  controlPlayback: (entityId: string, action: 'media_play' | 'media_pause' | 'media_stop') => void;
  // Whether this device lets its camera be watched from the others.
  cameraAllowed: boolean;
  /** Allows or forbids it; allowing asks the browser first. False when the browser refused. */
  allowCamera: (allowed: boolean) => Promise<boolean>;
  // Whether this device says on its screen that its camera sends.
  cameraNotice: boolean;
  setCameraNotice: (shown: boolean) => void;
  // Whether the page reloads itself after losing Home Assistant (connectionRecovery.ts).
  recovery: boolean;
  setRecovery: (on: boolean) => void;
};

/** One request to Home Assistant: it throws when refused and reports nothing by itself. */
export type AgentAsk = (message: Record<string, unknown>) => ReturnType<DashboardHaApiCaller>;

/** The board's service caller, always the latest one. */
export type AgentCallServiceRef = RefObject<(domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>>;
