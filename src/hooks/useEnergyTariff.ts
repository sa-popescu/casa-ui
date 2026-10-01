import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createHaAppConfigurationsRepository,
  type AppConfigurationSaveResult,
  type SharedAppConfigurationsDocument,
} from '../services/haAppConfigurationsRepository';
import type { DashboardHaApiCaller } from '../services/haDashboardConfigurationRepository';
import {
  ENERGY_TARIFF_APP_ID,
  readSharedEnergyTariff,
  serializeEnergyTariff,
  type EnergyTariff,
} from '../services/energyTariff';

/**
 * The household's electricity tariff, in Casa UI's shared app configuration
 * in Home Assistant. Everyone reads it; only a Home Assistant administrator
 * saves it (the repository refuses the others before asking Home Assistant).
 */

export type EnergyTariffStatus = 'loading' | 'ready' | 'offline' | 'unavailable';
export type EnergyTariffSaveOutcome = 'saved' | 'conflict' | 'unauthorized' | 'offline' | 'error';

type Options = {
  connected: boolean;
  callApi: DashboardHaApiCaller | null | undefined;
  canConfigure: boolean;
  userId: string;
};

type State = { status: EnergyTariffStatus; tariff: EnergyTariff | null; revision: number | null };

function tariffOf(document: SharedAppConfigurationsDocument | null) {
  return document ? readSharedEnergyTariff(document.apps) : null;
}

function outcomeOf(result: AppConfigurationSaveResult): EnergyTariffSaveOutcome {
  return result.status === 'unsupported' ? 'error' : result.status;
}

export function useEnergyTariff({ connected, callApi, canConfigure, userId }: Options) {
  const [state, setState] = useState<State>({ status: 'loading', tariff: null, revision: null });
  const optionsRef = useRef({ connected, callApi, canConfigure, userId });
  optionsRef.current = { connected, callApi, canConfigure, userId };
  const stateRef = useRef(state);
  stateRef.current = state;
  const savingRef = useRef(false);

  const repositoryRef = useRef(
    createHaAppConfigurationsRepository({
      callApi: (message, options) => {
        const call = optionsRef.current.callApi;
        if (!call) return Promise.reject(new Error('Home Assistant is not available.'));
        return call(message, options);
      },
      isConnected: () => optionsRef.current.connected && Boolean(optionsRef.current.callApi),
      canManage: () => optionsRef.current.canConfigure,
    }),
  );

  const apply = useCallback((document: SharedAppConfigurationsDocument | null) => {
    const next: State = { status: 'ready', tariff: tariffOf(document), revision: document ? document.revision : null };
    stateRef.current = next;
    setState(next);
  }, []);

  const load = useCallback(async () => {
    if (savingRef.current) return;
    let result: Awaited<ReturnType<ReturnType<typeof createHaAppConfigurationsRepository>['load']>>;
    try {
      result = await repositoryRef.current.load();
    } catch (error) {
      console.warn('[CasaUI:energy] the tariff could not be read', error);
      result = { status: 'error' };
    }
    if (savingRef.current) return;
    if (result.status === 'found') apply(result.document);
    else if (result.status === 'empty') apply(null);
    else {
      // A tariff read once stays in use.
      setState((current) =>
        current.status === 'ready'
          ? current
          : { status: result.status === 'offline' ? 'offline' : 'unavailable', tariff: null, revision: null },
      );
    }
  }, [apply]);

  useEffect(() => {
    if (!connected || !callApi) {
      setState((current) => (current.status === 'ready' ? current : { ...current, status: 'offline' }));
      return undefined;
    }
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [callApi, connected, load]);

  /**
   * Saves a tariff, or removes it with null. The shared document holds every
   * app's settings under one revision: if another app saved in between, the
   * change is written once more on top of what is stored now.
   */
  const save = useCallback(
    async (tariff: EnergyTariff | null): Promise<EnergyTariffSaveOutcome> => {
      if (!optionsRef.current.canConfigure) return 'unauthorized';
      savingRef.current = true;
      try {
        const value = tariff ? serializeEnergyTariff(tariff, optionsRef.current.userId) : null;
        const repository = repositoryRef.current;
        let result = await repository.saveAppConfiguration(
          ENERGY_TARIFF_APP_ID,
          value,
          stateRef.current.revision,
          optionsRef.current.userId,
        );
        if (result.status === 'conflict') {
          result = await repository.saveAppConfiguration(
            ENERGY_TARIFF_APP_ID,
            value,
            result.current ? result.current.revision : null,
            optionsRef.current.userId,
          );
        }
        if (result.status === 'saved') apply(result.document);
        else console.warn('[CasaUI:energy] the tariff was not saved', result.status);
        return outcomeOf(result);
      } catch (error) {
        console.warn('[CasaUI:energy] the tariff was not saved', error);
        return 'error';
      } finally {
        savingRef.current = false;
      }
    },
    [apply],
  );

  return { status: state.status, tariff: state.tariff, save, reload: load };
}
