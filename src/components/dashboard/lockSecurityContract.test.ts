// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readSource(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

// The lock flow lives in the board's lock commands; the compact detail
// sheets reach it through the compact device commands.
const LOCK_COMMANDS = 'src/components/dashboard/mainboard/useLockCommands.ts';
const COMPACT_DEVICE_COMMANDS = 'src/components/dashboard/mainboard/compactDeviceCommands.ts';

describe('lock command security contract', () => {
  it('never appends a stored lock code inside the low-level service caller', () => {
    const lockCommands = readSource(LOCK_COMMANDS);

    expect(lockCommands).toContain("const actionCode = code?.trim();");
    expect(lockCommands).not.toContain("const actionCode = code?.trim() || defaultCode");
  });

  it('requires authorization when either device confirmation or a lock code is configured', () => {
    const lockCommands = readSource(LOCK_COMMANDS);

    expect(lockCommands).toContain('targetWidget.lockRequireAuthToUnlock || configuredCode');
    expect(lockCommands).toContain('if (!targetWidget.lockRequireAuthToUnlock)');
    expect(lockCommands).toMatch(/if \(!targetWidget\.lockRequireAuthToUnlock\) \{\s+return showCodeFallback\(\);/);
    expect(lockCommands).toContain("requestAuthenticatedLockAction(targetWidget, 'unlock'");
    expect(lockCommands).toContain("requestAuthenticatedLockAction(targetWidget, 'open'");
  });

  it('does not pass a stored code from the lock detail or the card settings to sensitive actions', () => {
    const detail = readSource('src/compact/detail/LockDetail.tsx');
    const settings = readSource('src/compact/detail/CardSettingsSheet.tsx');
    const compactCommands = readSource(COMPACT_DEVICE_COMMANDS);

    // The detail's unlock and open take no code: the board's protected flow
    // asks for it, or for a device confirmation.
    expect(detail).toContain('onUnlock: () => void;');
    expect(detail).toContain('onOpen: () => void;');
    expect(compactCommands).toContain('onUnlock: () => void security.unlockDoorFromContext(),');
    expect(compactCommands).toContain('onOpen: () => void security.openDoorFromContext(),');
    // The settings only store codes; they never run a lock command.
    expect(settings).toContain('setWidgetSecrets(');
    expect(settings).not.toMatch(/unlockDoor|openDoor|lockDoor|callHaService/);
  });
});
