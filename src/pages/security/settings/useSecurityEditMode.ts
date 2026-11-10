/**
 * Edit mode on the Security page: the board's own edit mode or the pencil on
 * a phone, for those allowed to manage security, and which picker is open.
 *
 * The state and the effects that reset it are two hooks, because the page
 * runs other effects between reading the state and resetting it, and effects
 * run in the order their hooks are called.
 */
import { useEffect, useState } from 'react';

export function useSecurityEditMode({
  isEditMode,
  canManageSecurity,
}: {
  isEditMode: boolean;
  canManageSecurity: boolean;
}) {
  const [isSensorSelectorOpen, setIsSensorSelectorOpen] = useState(false);
  const [isCameraSelectorOpen, setIsCameraSelectorOpen] = useState(false);
  const [isMobileSecurityEditMode, setIsMobileSecurityEditMode] = useState(false);
  const effectiveSecurityEditMode = canManageSecurity && (isEditMode || isMobileSecurityEditMode);

  return {
    isSensorSelectorOpen,
    setIsSensorSelectorOpen,
    isCameraSelectorOpen,
    setIsCameraSelectorOpen,
    isMobileSecurityEditMode,
    setIsMobileSecurityEditMode,
    effectiveSecurityEditMode,
  };
}

export type SecurityEditMode = ReturnType<typeof useSecurityEditMode>;

/** Closes the pickers when edit mode ends, and ends it when the permission goes. */
export function useSecurityEditModeResets({
  editMode,
  canManageSecurity,
  setSettingsSaveError,
}: {
  editMode: SecurityEditMode;
  canManageSecurity: boolean;
  setSettingsSaveError: (message: string) => void;
}) {
  const {
    effectiveSecurityEditMode,
    setIsSensorSelectorOpen,
    setIsCameraSelectorOpen,
    setIsMobileSecurityEditMode,
  } = editMode;

  // The setters in the dependency lists never change, so each effect still
  // runs only when edit mode, or the permission, does.
  useEffect(() => {
    if (!effectiveSecurityEditMode) {
      setIsSensorSelectorOpen(false);
      setIsCameraSelectorOpen(false);
      setSettingsSaveError('');
    }
  }, [effectiveSecurityEditMode, setIsSensorSelectorOpen, setIsCameraSelectorOpen, setSettingsSaveError]);

  useEffect(() => {
    if (canManageSecurity) return;
    setIsMobileSecurityEditMode(false);
    setIsSensorSelectorOpen(false);
    setIsCameraSelectorOpen(false);
  }, [canManageSecurity, setIsMobileSecurityEditMode, setIsSensorSelectorOpen, setIsCameraSelectorOpen]);
}
