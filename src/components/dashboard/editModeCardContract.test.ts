// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readSource(path: string) {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('edit-mode card interaction contract', () => {
  it('removes device command adapters while edit mode is active', () => {
    const renderer = readSource('src/components/widgets/CardRenderer.tsx');
    const guardedCommands = renderer.match(/controlsEnabled && on[A-Z][A-Za-z]+/g) ?? [];

    expect(guardedCommands.length).toBeGreaterThanOrEqual(20);
    expect(renderer).toContain('const controlsEnabled = !isEditMode && isInteractive');
  });
});
