/**
 * The Consumption configuration as React state: read once from this browser,
 * saved back on every change, and the edits the configuration editor makes.
 * The shapes live in services/consumptionTypes, the defaults in
 * services/consumptionDefaults and the storage in
 * services/consumptionConfigStorage.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { readStoredConfig, writeStoredConfig } from '../services/consumptionConfigStorage';
import { DEFAULT_CONSUMPTION_CONFIG } from '../services/consumptionDefaults';
import type {
  ConsumptionEntityConfig,
  ConsumptionEntityField,
  MeasuredApplianceField,
} from '../services/consumptionTypes';

export function useConsumptionConfig() {
  const [config, setConfig] = useState<ConsumptionEntityConfig>(readStoredConfig);

  useEffect(() => {
    writeStoredConfig(config);
  }, [config]);

  const updateConfigField = useCallback((field: ConsumptionEntityField, value: string) => {
    setConfig((current) => ({
      ...current,
      [field]: value.trim(),
    }));
  }, []);

  const updateApplianceField = useCallback(
    (applianceId: string, field: MeasuredApplianceField, value: string) => {
      setConfig((current) => ({
        ...current,
        appliances: current.appliances.map((appliance) =>
          appliance.id === applianceId ? { ...appliance, [field]: value.trim() } : appliance,
        ),
      }));
    },
    [],
  );

  const addAppliance = useCallback(() => {
    setConfig((current) => ({
      ...current,
      appliances: [
        ...current.appliances,
        {
          id: `appliance-${Date.now()}`,
          label: '',
          powerEntityId: '',
          todayEnergyEntityId: '',
          monthEnergyEntityId: '',
        },
      ],
    }));
  }, []);

  const removeAppliance = useCallback((applianceId: string) => {
    setConfig((current) => ({
      ...current,
      appliances: current.appliances.filter((appliance) => appliance.id !== applianceId),
    }));
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(DEFAULT_CONSUMPTION_CONFIG);
  }, []);

  const memoizedConfig = useMemo(() => config, [config]);

  return {
    config: memoizedConfig,
    updateConfigField,
    updateApplianceField,
    addAppliance,
    removeAppliance,
    resetConfig,
  };
}
