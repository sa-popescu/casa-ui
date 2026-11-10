/**
 * Removes the alarm PIN an old version of the page kept in the browser's
 * storage. The codes live with the alarm profiles now; the page only clears it.
 */
import { useEffect } from 'react';

const LEGACY_SECURITY_ALARM_PIN_STORAGE_KEY = 'ha.dashboard.security.alarmPin';

export function useLegacyAlarmPinCleanup() {
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(LEGACY_SECURITY_ALARM_PIN_STORAGE_KEY);
    }
  }, []);
}
