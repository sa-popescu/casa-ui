// The irrigation configuration the workspace holds: the one in use, the draft
// the settings pages edit, where the shared copy stands (status and revision),
// and whether the draft differs from what was last stored. Loading and saving
// are in useIrrigationConfigurationSync, which is handed this state.

import React from 'react';
import { normalizeIrrigationConfig, readStoredIrrigationConfig } from '../../components/apps/irrigation/irrigationStoredConfig';
import type { IrrigationConfigurationStatus } from '../../components/apps/irrigation/irrigationWorkspaceTypes';

export function useIrrigationConfigurationState(haConnected: boolean) {
  const [irrigationConfig, setIrrigationConfig] = React.useState(() => readStoredIrrigationConfig());
  const [irrigationConfigurationDraft, setIrrigationConfigurationDraft] = React.useState(
    () => readStoredIrrigationConfig(),
  );
  const [configurationStatus, setConfigurationStatus] = React.useState<IrrigationConfigurationStatus>(
    haConnected ? 'loading' : 'offline',
  );
  const [configurationRevision, setConfigurationRevision] = React.useState<number | null>(null);
  const [persistedConfigurationSignature, setPersistedConfigurationSignature] = React.useState('');

  const irrigationConfigurationSignature = React.useMemo(
    () => JSON.stringify(normalizeIrrigationConfig(irrigationConfigurationDraft)),
    [irrigationConfigurationDraft],
  );
  const hasUnsavedConfigurationChanges = irrigationConfigurationSignature !== persistedConfigurationSignature;

  return {
    irrigationConfig,
    setIrrigationConfig,
    irrigationConfigurationDraft,
    setIrrigationConfigurationDraft,
    configurationStatus,
    setConfigurationStatus,
    configurationRevision,
    setConfigurationRevision,
    setPersistedConfigurationSignature,
    hasUnsavedConfigurationChanges,
  };
}

export type IrrigationConfigurationState = ReturnType<typeof useIrrigationConfigurationState>;
