import { DEFAULT_LOCALE, translateForLocale, type AppLocale } from '../i18n/I18nProvider';

export type AlarmSecurityActionKind =
  | 'arm_home'
  | 'arm_away'
  | 'arm_night'
  | 'arm_vacation'
  | 'arm_custom_bypass'
  | 'disarm'
  | 'trigger';

export type AlarmCodeFormat = 'number' | 'text' | 'unknown';

export type AlarmCredentialKind = 'none' | 'ha_code' | 'combined_code';

export type AlarmActionAuthOptions = {
  deviceAuthVerified?: boolean;
  manualCodeVerified?: boolean;
};

export type AlarmSecurityRequirement = {
  credentialKind: AlarmCredentialKind;
  needsCodeInput: boolean;
  needsHaCode: boolean;
  needsDashboardPin: boolean;
  allowsDeviceAuth: boolean;
  risk: 'normal' | 'sensitive' | 'danger';
  codeFormat: AlarmCodeFormat;
  title: string;
  description: string;
  inputLabel: string;
};

export type AlarmManualCodeSubmissionResult =
  | { ok: true; haCode: string | undefined }
  | { ok: false; reason: 'missing' | 'credential_mismatch' };

export type ResolveAlarmSecurityRequirementOptions = {
  action: AlarmSecurityActionKind;
  codeArmRequired?: boolean;
  codeFormat?: string | null;
  storedHaPinConfigured?: boolean;
  localExtraPinConfigured?: boolean;
  deviceAuthEnabled?: boolean;
  /** Locale used for the human readable title, description and input label. */
  locale?: AppLocale;
};

const ARM_ACTIONS = new Set<AlarmSecurityActionKind>([
  'arm_home',
  'arm_away',
  'arm_night',
  'arm_vacation',
  'arm_custom_bypass',
]);

function normalizeCodeFormat(codeFormat?: string | null): AlarmCodeFormat {
  if (typeof codeFormat !== 'string') {
    return 'unknown';
  }
  return codeFormat.toLowerCase() === 'text' ? 'text' : 'number';
}

export function isAlarmArmAction(action: AlarmSecurityActionKind) {
  return ARM_ACTIONS.has(action);
}

export function resolveAlarmSecurityRequirement({
  action,
  codeArmRequired = false,
  codeFormat,
  storedHaPinConfigured = false,
  localExtraPinConfigured = false,
  deviceAuthEnabled = false,
  locale = DEFAULT_LOCALE,
}: ResolveAlarmSecurityRequirementOptions): AlarmSecurityRequirement {
  const normalizedCodeFormat = normalizeCodeFormat(codeFormat);
  const entityCanUseCode = normalizedCodeFormat !== 'unknown' || storedHaPinConfigured || codeArmRequired;
  const isSensitiveAction = action === 'disarm' || action === 'trigger';
  const needsAlarmPin =
    (isAlarmArmAction(action) && codeArmRequired) ||
    (isSensitiveAction && (entityCanUseCode || localExtraPinConfigured));
  const allowsDeviceAuth = deviceAuthEnabled && (needsAlarmPin || isSensitiveAction);
  const inputLabel = translateForLocale(
    locale,
    localExtraPinConfigured ? 'alarm.auth.combinedPin' : 'alarm.auth.pin',
  );

  if (needsAlarmPin) {
    return {
      credentialKind: localExtraPinConfigured ? 'combined_code' : 'ha_code',
      needsCodeInput: true,
      needsHaCode: true,
      needsDashboardPin: localExtraPinConfigured,
      allowsDeviceAuth,
      risk: action === 'trigger' ? 'danger' : action === 'disarm' ? 'sensitive' : 'normal',
      codeFormat: normalizedCodeFormat,
      title: translateForLocale(locale, 'platform.alarm.confirmTitle'),
      description: translateForLocale(locale, 'platform.alarm.enterPin'),
      inputLabel,
    };
  }

  return {
    credentialKind: 'none',
    needsCodeInput: false,
    needsHaCode: false,
    needsDashboardPin: false,
    allowsDeviceAuth,
    risk: action === 'trigger' ? 'danger' : action === 'disarm' ? 'sensitive' : 'normal',
    codeFormat: normalizedCodeFormat,
    title: translateForLocale(locale, 'platform.alarm.confirmTitle'),
    description: translateForLocale(
      locale,
      allowsDeviceAuth ? 'platform.alarm.verifyDevice' : 'platform.alarm.noConfirmation',
    ),
    inputLabel,
  };
}

export function resolveAlarmManualCodeSubmission({
  inputCode,
  localExtraCode,
  storedHaCode,
  requiresCode,
}: {
  inputCode: string;
  localExtraCode?: string;
  storedHaCode?: string;
  requiresCode: boolean;
}): AlarmManualCodeSubmissionResult {
  if (!requiresCode) {
    return { ok: true, haCode: undefined };
  }

  const trimmedCode = inputCode.trim();
  const trimmedLocalExtra = localExtraCode?.trim() ?? '';
  if (!trimmedCode || (trimmedLocalExtra && trimmedCode.length <= trimmedLocalExtra.length)) {
    return { ok: false, reason: 'missing' };
  }

  if (trimmedLocalExtra && !trimmedCode.endsWith(trimmedLocalExtra)) {
    return { ok: false, reason: 'credential_mismatch' };
  }

  const haCode = trimmedLocalExtra ? trimmedCode.slice(0, -trimmedLocalExtra.length) : trimmedCode;
  const configuredHaCode = storedHaCode?.trim() ?? '';
  if (configuredHaCode && haCode !== configuredHaCode) {
    return { ok: false, reason: 'credential_mismatch' };
  }

  return {
    ok: true,
    haCode,
  };
}
