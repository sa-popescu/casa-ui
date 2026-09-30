import { useEffect, useState } from 'react';
import { INITIAL_AUTH_ATTEMPT_STATE } from '../../../services/securityAuth';
import type { AlarmQuickAuthAction, LockQuickAuthAction } from './securityCommandModel';

/**
 * The keypad in front of an alarm or lock command that needs a code or a
 * device confirmation: which command waits, what was typed, and how many
 * wrong attempts there were (the rate limit).
 */
export function useSecurityQuickAuthState() {
  const [pendingQuickAlarmAction, setPendingQuickAlarmAction] = useState<AlarmQuickAuthAction | null>(null);
  const [pendingQuickLockAction, setPendingQuickLockAction] = useState<LockQuickAuthAction | null>(null);
  const [hasMountedQuickSecurityAuth, setHasMountedQuickSecurityAuth] = useState(false);
  const [quickAlarmAuthCode, setQuickAlarmAuthCode] = useState('');
  const [quickAlarmSubmissionError, setQuickAlarmSubmissionError] = useState('');
  const [quickAlarmAuthAttemptState, setQuickAlarmAuthAttemptState] = useState(INITIAL_AUTH_ATTEMPT_STATE);
  const [quickLockAuthAttemptState, setQuickLockAuthAttemptState] = useState(INITIAL_AUTH_ATTEMPT_STATE);
  const [isQuickAlarmAuthBusy, setIsQuickAlarmAuthBusy] = useState(false);
  const [isLockAuthBusy, setIsLockAuthBusy] = useState(false);

  const isQuickSecurityAuthOpen = Boolean(pendingQuickAlarmAction || pendingQuickLockAction);
  // Kept mounted after first use, so its closing animation and the state of
  // the PIN fallback are not cut short by the lazy boundary.
  useEffect(() => {
    if (isQuickSecurityAuthOpen) {
      setHasMountedQuickSecurityAuth(true);
    }
  }, [isQuickSecurityAuthOpen]);

  return {
    pendingQuickAlarmAction,
    setPendingQuickAlarmAction,
    pendingQuickLockAction,
    setPendingQuickLockAction,
    hasMountedQuickSecurityAuth,
    isQuickSecurityAuthOpen,
    quickAlarmAuthCode,
    setQuickAlarmAuthCode,
    quickAlarmSubmissionError,
    setQuickAlarmSubmissionError,
    quickAlarmAuthAttemptState,
    setQuickAlarmAuthAttemptState,
    quickLockAuthAttemptState,
    setQuickLockAuthAttemptState,
    isQuickAlarmAuthBusy,
    setIsQuickAlarmAuthBusy,
    isLockAuthBusy,
    setIsLockAuthBusy,
  };
}

export type SecurityQuickAuthState = ReturnType<typeof useSecurityQuickAuthState>;
