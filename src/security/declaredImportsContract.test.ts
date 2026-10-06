// @vitest-environment node

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findUndeclaredImports, packageNameOf } from '../../scripts/declared-imports-contract.mjs';

const projectDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('declared imports', () => {
  it('names the package a specifier belongs to', () => {
    expect(packageNameOf('vite/client')).toBe('vite');
    expect(packageNameOf('@playwright/test')).toBe('@playwright/test');
    expect(packageNameOf('maplibre-gl/dist/maplibre-gl.css')).toBe('maplibre-gl');
  });

  // An undeclared package resolves on one machine and not on the next: npm 11
  // no longer installs what only an optional peer asked for.
  it('finds every imported package in package.json', () => {
    expect(findUndeclaredImports({ projectDirectory })).toEqual([]);
  }, 20_000);

  it('installs one esbuild, the one Vite uses', () => {
    const lock = JSON.parse(readFileSync(join(projectDirectory, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, unknown>;
    };
    const copies = Object.keys(lock.packages).filter((key) => key.endsWith('node_modules/esbuild'));
    // Two copies mean the range in devDependencies no longer matches Vite's:
    // set it to the range Vite asks for and install again.
    expect(copies).toEqual(['node_modules/esbuild']);
  });
});
