// The shapes of the "does not answer" report: failing integrations, and
// unavailable devices grouped by integration.

import type { HealthSeverity } from './healthTypes';

export type FailingIntegration = {
  entryId: string;
  domain: string;
  label: string;
  title: string;
  state: string;
  reason?: string;
  reasonKey?: string;
  severity: HealthSeverity;
  /** Devices whose entities are unavailable because of it, by name. */
  deviceNames: string[];
  unavailableEntityCount: number;
};

export type UnavailableEntity = { entityId: string; name: string };

export type UnavailableDevice = {
  key: string;
  /** Absent for the entities of an integration that belong to no device. */
  deviceId?: string;
  name?: string;
  areaName?: string;
  unavailable: UnavailableEntity[];
  /** The device's own entities (no diagnostics, settings or hidden ones). */
  total: number;
  /** Every one of them is unavailable: the device does not answer at all. */
  whole: boolean;
  sinceMs?: number;
  /** The earliest unavailable entity went unavailable when Home Assistant started. */
  sinceStartup: boolean;
  /** Only a media player (and its buttons) does not answer: a TV or speaker that is off. */
  mediaOnly: boolean;
  severity: HealthSeverity;
};

export type UnavailableIntegrationGroup = {
  domain: string;
  label: string;
  devices: UnavailableDevice[];
};

export type UnavailableReport = {
  integrations: FailingIntegration[];
  groups: UnavailableIntegrationGroup[];
};
