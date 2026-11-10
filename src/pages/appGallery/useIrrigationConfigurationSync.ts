// Keeps the irrigation configuration where it is stored: a copy in this
// browser, written on every change, and the shared document in Home
// Assistant, loaded when the connection is there and saved on request with
// the revision it was read at.

import React from 'react';
import { validateIrrigationConfiguration } from '../../components/apps/irrigation/irrigationConfigurationModel';
import { normalizeIrrigationConfig } from '../../components/apps/irrigation/irrigationStoredConfig';
import type {
  IrrigationApiCaller,
  IrrigationNotify,
  IrrigationStates,
} from '../../components/apps/irrigation/irrigationWorkspaceTypes';
import { useI18n } from '../../i18n/I18nProvider';
import {
  createHaAppConfigurationsRepository,
  IRRIGATION_CONFIGURATION_CACHE_KEY,
} from '../../services/haAppConfigurationsRepository';
import type { IrrigationConfigurationState } from './useIrrigationConfigurationState';

export function useIrrigationConfigurationSync({
  state,
  canConfigureApps,
  currentUserId,
  haConnected,
  haStates,
  onCallApi,
  onNotify,
}: {
  state: IrrigationConfigurationState;
  canConfigureApps: boolean;
  currentUserId: string | null;
  haConnected: boolean;
  haStates: IrrigationStates;
  onCallApi: IrrigationApiCaller | undefined;
  onNotify: IrrigationNotify | undefined;
}) {
  const { t } = useI18n();
  const {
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
  } = state;

  const appConfigurationsRepository = React.useMemo(
    () => typeof onCallApi === 'function'
      ? createHaAppConfigurationsRepository({
          callApi: onCallApi,
          isConnected: () => haConnected,
          canManage: () => canConfigureApps,
        })
      : null,
    [canConfigureApps, haConnected, onCallApi],
  );

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    window.localStorage.setItem(IRRIGATION_CONFIGURATION_CACHE_KEY, JSON.stringify(irrigationConfig));
  }, [irrigationConfig]);

  React.useEffect(() => {
    if (!haConnected || !appConfigurationsRepository) {
      setConfigurationStatus('offline');
      return undefined;
    }

    let cancelled = false;
    setConfigurationStatus('loading');
    const loadSharedConfiguration = async () => {
      const result = await appConfigurationsRepository.load();
      if (cancelled) return;
      if (result.status === 'found') {
        const storedIrrigation = result.document.apps.irrigation;
        setConfigurationRevision(result.document.revision);
        if (storedIrrigation && typeof storedIrrigation === 'object') {
          const normalized = normalizeIrrigationConfig(storedIrrigation);
          setIrrigationConfig(normalized);
          setIrrigationConfigurationDraft(normalized);
          setPersistedConfigurationSignature(JSON.stringify(normalized));
        } else {
          setPersistedConfigurationSignature('');
        }
        setConfigurationStatus('ready');
        return;
      }
      if (result.status === 'empty') {
        setConfigurationRevision(null);
        setPersistedConfigurationSignature('');
        setConfigurationStatus('ready');
        return;
      }
      setConfigurationStatus(result.status);
    };
    void loadSharedConfiguration();
    return () => {
      cancelled = true;
    };
    // The setters below are React's own state setters, which never change, so
    // listing them makes the load run no more often than it did.
  }, [
    appConfigurationsRepository,
    haConnected,
    setConfigurationRevision,
    setConfigurationStatus,
    setIrrigationConfig,
    setIrrigationConfigurationDraft,
    setPersistedConfigurationSignature,
  ]);

  React.useEffect(() => {
    if (configurationStatus === 'saved' && hasUnsavedConfigurationChanges) {
      setConfigurationStatus('ready');
    }
  }, [configurationStatus, hasUnsavedConfigurationChanges, setConfigurationStatus]);

  const saveSharedIrrigationConfiguration = async () => {
    if (!canConfigureApps || !appConfigurationsRepository || !haConnected || !currentUserId) {
      setConfigurationStatus(haConnected ? 'error' : 'offline');
      return;
    }
    const normalized = normalizeIrrigationConfig(irrigationConfigurationDraft);
    const blockingIssues = validateIrrigationConfiguration(normalized, haStates)
      .filter((issue) => issue.severity === 'error');
    if (blockingIssues.length > 0) {
      setConfigurationStatus('ready');
      if (typeof onNotify === 'function') {
        onNotify('warning', t('irrigation.config.errors', { count: blockingIssues.length }));
      }
      return;
    }
    setConfigurationStatus('saving');
    const result = await appConfigurationsRepository.saveAppConfiguration(
      'irrigation',
      normalized,
      configurationRevision,
      currentUserId,
    );
    if (result.status === 'saved') {
      setIrrigationConfig(normalized);
      setIrrigationConfigurationDraft(normalized);
      setConfigurationRevision(result.document.revision);
      setPersistedConfigurationSignature(JSON.stringify(normalized));
      setConfigurationStatus('saved');
      if (typeof onNotify === 'function') onNotify('info', t('irrigation.notify.saved'));
      return;
    }
    if (result.status === 'conflict') {
      setConfigurationRevision(result.current?.revision ?? null);
      setConfigurationStatus('conflict');
      if (typeof onNotify === 'function') onNotify('warning', t('irrigation.notify.conflict'));
      return;
    }
    setConfigurationStatus(result.status);
    if (typeof onNotify === 'function') onNotify('alert', t('irrigation.notify.saveFailed'));
  };

  return { saveSharedIrrigationConfiguration };
}
