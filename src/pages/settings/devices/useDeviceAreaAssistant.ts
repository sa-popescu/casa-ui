// The area assignment assistant shared by the hub and the Devices page: how
// many devices have no room, who may place them, and the props of the dialog
// that writes the area onto a device.

import { useMemo, useState, type ComponentProps } from 'react';
import {
  SettingsDeviceAreaAssistant,
  countDeviceAreaCandidates,
  type DeviceAreaAssignmentResult,
} from '../../../components/settings/SettingsDeviceAreaAssistant';
import { useDashboardSecurity, type AccessDecision } from '../../../security/dashboardAccess';
import type { SettingsHouse } from '../settingsPageTypes';

export type DeviceAreaAssistant = {
  candidateCount: number;
  access: AccessDecision;
  open: () => void;
  dialogProps: ComponentProps<typeof SettingsDeviceAreaAssistant>;
};

export function useDeviceAreaAssistant(house: SettingsHouse): DeviceAreaAssistant {
  const security = useDashboardSecurity();
  const { areas, deviceRegistry, entityRegistry, connected, callApi } = house;
  const [deviceAreaAssistantOpen, setDeviceAreaAssistantOpen] = useState(false);
  // Writing an area onto a device is an administrative registry change, the
  // same authority the room editor needs, so it rides on `manage_rooms`.
  const deviceAreaAccess = security.decisions.manage_rooms;
  const deviceAreaCandidateCount = useMemo(
    () =>
      countDeviceAreaCandidates({
        deviceRegistry,
        entityRegistry,
        areas,
      }),
    [areas, deviceRegistry, entityRegistry],
  );

  const assignDeviceArea = async (
    deviceId: string,
    areaId: string,
  ): Promise<DeviceAreaAssignmentResult> => {
    if (!deviceAreaAccess.allowed) return { status: 'unauthorized' };
    if (!connected || !callApi) return { status: 'offline' };
    try {
      const result = await callApi({
        type: 'config/device_registry/update',
        device_id: deviceId,
        area_id: areaId,
      });
      // The bridge resolves to null when Home Assistant rejects the message.
      // Nothing was written, so the row must stay exactly as it was.
      return result === null ? { status: 'failed' } : { status: 'saved' };
    } catch {
      return { status: 'failed' };
    }
  };

  return {
    candidateCount: deviceAreaCandidateCount,
    access: deviceAreaAccess,
    open: () => setDeviceAreaAssistantOpen(true),
    dialogProps: {
      isOpen: deviceAreaAssistantOpen,
      onClose: () => setDeviceAreaAssistantOpen(false),
      deviceRegistry,
      entityRegistry,
      areas,
      access: deviceAreaAccess,
      connected,
      onAssignArea: assignDeviceArea,
    },
  };
}
