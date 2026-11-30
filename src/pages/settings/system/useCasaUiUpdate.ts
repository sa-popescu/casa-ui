// Casa UI's own update from inside Casa UI: install the release HACS offers,
// restart Home Assistant into it, and reload this page onto the new frontend.
// See casaUiUpdateModel.ts for how the steps are told apart.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reloadWholeApp } from '../../../compact/devices/connectionRecovery';
import { useDashboardSecurity } from '../../../security/dashboardAccess';
import type { SettingsDashboardProps, SettingsServiceCaller } from '../settingsPageTypes';
import {
  findCasaUiUpdateEntity,
  readPanelVersion,
  resolveCasaUiUpdate,
  type CasaUiUpdate,
} from './casaUiUpdateModel';
import type { UpdateEntityMatch } from './updateEntitiesModel';

const RESTART_GIVE_UP_MS = 5 * 60_000;
// Read when used rather than at import, so a test can stand in a version.
function runningVersion() {
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
}

export type CasaUiUpdateState = CasaUiUpdate & {
  /** Whether this person may install the update (manage_system_maintenance). */
  canInstall: boolean;
  /** Whether this person may restart Home Assistant. */
  canRestart: boolean;
  /** An install or restart call is on its way. */
  busy: boolean;
  /** Home Assistant was asked to restart and is not back yet. */
  restarting: boolean;
  error: 'install' | 'restart' | null;
  install: () => Promise<void>;
  restart: () => Promise<void>;
  reload: () => void;
};

export function useCasaUiUpdate({
  updateEntities,
  isConnected,
  onCallService,
  onCallHaApi,
}: {
  updateEntities: UpdateEntityMatch[];
  isConnected: boolean;
  onCallService: SettingsServiceCaller;
  onCallHaApi?: SettingsDashboardProps['onCallHaApi'];
}): CasaUiUpdateState {
  const security = useDashboardSecurity();
  const canInstall = security.can('manage_system_maintenance');
  const canRestart = security.can('restart_home_assistant');
  const entry = useMemo(() => findCasaUiUpdateEntity(updateEntities), [updateEntities]);
  const installed = entry?.installed ?? '';

  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<'install' | 'restart' | null>(null);
  // Set when this page asked for the restart, so it reloads itself once Home
  // Assistant is back on the new release instead of asking for a second tap.
  const reloadAfterRestart = useRef(false);

  // The version the running integration registered its panel with. Read
  // again on every reconnection (a restart ends with one) and whenever HACS
  // reports a different installed version.
  useEffect(() => {
    if (!isConnected || !onCallHaApi || !installed) return;
    let cancelled = false;
    void onCallHaApi({ type: 'get_panels' }, { reportError: false })
      .then((panels) => {
        if (!cancelled) setServerVersion(readPanelVersion(panels));
      })
      .catch(() => {
        if (!cancelled) setServerVersion(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isConnected, onCallHaApi, installed]);

  // Home Assistant drops the connection while it restarts; once it is back
  // the restart is over, whichever way it went. A restart that never drops
  // the connection stops counting as one after a few minutes.
  const sawDisconnect = useRef(false);
  useEffect(() => {
    if (!restarting) return;
    if (!isConnected) {
      sawDisconnect.current = true;
      return;
    }
    if (sawDisconnect.current) {
      sawDisconnect.current = false;
      setRestarting(false);
      return;
    }
    const timer = window.setTimeout(() => setRestarting(false), RESTART_GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [restarting, isConnected]);

  const update = resolveCasaUiUpdate(entry, runningVersion(), serverVersion);

  useEffect(() => {
    if (update.phase === 'reload' && reloadAfterRestart.current) {
      reloadAfterRestart.current = false;
      reloadWholeApp();
    }
  }, [update.phase]);

  const install = useCallback(async () => {
    if (!canInstall || !update.entityId || busy) return;
    setError(null);
    setBusy(true);
    const ok = await onCallService('update', 'install', { entity_id: update.entityId });
    setBusy(false);
    if (!ok) setError('install');
  }, [busy, canInstall, onCallService, update.entityId]);

  const restart = useCallback(async () => {
    if (!canRestart || busy) return;
    setError(null);
    setBusy(true);
    const ok = await onCallService('homeassistant', 'restart', {});
    setBusy(false);
    if (!ok) {
      setError('restart');
      return;
    }
    reloadAfterRestart.current = true;
    sawDisconnect.current = false;
    setRestarting(true);
  }, [busy, canRestart, onCallService]);

  return {
    ...update,
    canInstall,
    canRestart,
    busy,
    restarting,
    error,
    install,
    restart,
    reload: () => reloadWholeApp(),
  };
}
