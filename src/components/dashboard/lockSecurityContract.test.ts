// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readSource(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('lock command security contract', () => {
  it('never appends a stored lock code inside the low-level service caller', () => {
    const mainBoard = readSource('src/components/dashboard/MainBoard.tsx');

    expect(mainBoard).toContain("const actionCode = code?.trim();");
    expect(mainBoard).not.toContain("const actionCode = code?.trim() || defaultCode");
  });

  it('requires authorization when either device confirmation or a lock code is configured', () => {
    const mainBoard = readSource('src/components/dashboard/MainBoard.tsx');

    expect(mainBoard).toContain('targetWidget.lockRequireAuthToUnlock || configuredCode');
    expect(mainBoard).toContain('if (!targetWidget.lockRequireAuthToUnlock)');
    expect(mainBoard).toMatch(/if \(!targetWidget\.lockRequireAuthToUnlock\) \{\s+return showCodeFallback\(\);/);
    expect(mainBoard).toContain("requestAuthenticatedLockAction(targetWidget, 'unlock'");
    expect(mainBoard).toContain("requestAuthenticatedLockAction(targetWidget, 'open'");
  });

  it('does not pass a stored code from the lock detail or the card settings to sensitive actions', () => {
    const detail = readSource('src/compact/detail/LockDetail.tsx');
    const settings = readSource('src/compact/detail/CardSettingsSheet.tsx');
    const mainBoard = readSource('src/components/dashboard/MainBoard.tsx');

    // The detail's unlock and open take no code: MainBoard's protected flow
    // asks for it, or for a device confirmation.
    expect(detail).toContain('onUnlock: () => void;');
    expect(detail).toContain('onOpen: () => void;');
    expect(mainBoard).toContain('onUnlock: () => void unlockDoorFromContext(),');
    expect(mainBoard).toContain('onOpen: () => void openDoorFromContext(),');
    // The settings only store codes; they never run a lock command.
    expect(settings).toContain('setWidgetSecrets(');
    expect(settings).not.toMatch(/unlockDoor|openDoor|lockDoor|callHaService/);
  });
});
