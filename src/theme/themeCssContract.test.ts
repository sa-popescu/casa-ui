// @vitest-environment node

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/assets/index.css'), 'utf8');

function readSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

function readComponentSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return readComponentSources(entryPath);
    return /\.(?:ts|tsx|jsx|css)$/.test(entry.name) && !entry.name.includes('.test.')
      ? [readFileSync(entryPath, 'utf8')]
      : [];
  });
}

describe('semantic theme CSS contract', () => {
  it('uses the bundled Geist face with the native stack behind it', () => {
    // Compact redesign: one typeface on every platform, served with the app.
    expect(css).toMatch(/--ui-font-system:\s*"Geist",\s*-apple-system,\s*BlinkMacSystemFont,\s*system-ui/);
    expect(css).toContain('font-family: var(--ui-font-system)');
    expect(css).toContain('-webkit-text-size-adjust: 100%');
    expect(css).toContain('url("./fonts/geist/geist-latin.woff2")');
    // latin-ext carries the Romanian ă, ș and ț.
    expect(css).toContain('url("./fonts/geist/geist-latin-ext.woff2")');
    // Nothing is fetched from a font CDN: the panel's CSP only allows 'self'.
    expect(css).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  it.each([
    '--ui-bg-canvas',
    '--ui-bg-elevated',
    '--ui-panel-bg',
    '--ui-page-bg',
    '--ui-surface-glass',
    '--ui-text-primary',
    '--ui-text-secondary',
    '--ui-border',
    '--ui-accent',
    '--ui-success',
    '--ui-warning',
    '--ui-danger',
    '--ui-focus-ring',
    '--ui-scrim',
  ])('defines %s for both resolved appearances', (token) => {
    const occurrences = css.match(new RegExp(`${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`, 'g')) ?? [];
    expect(occurrences.length).toBeGreaterThanOrEqual(2);
  });

  it('uses one compact page-title size across the primary dashboard pages', () => {
    const titleConsumers = [
      'src/pages/RoomsDashboard.tsx',
      'src/pages/SecurityDashboard.jsx',
      'src/pages/SettingsDashboard.tsx',
      'src/pages/Consumi.tsx',
    ].map(readSource);

    for (const consumer of titleConsumers) {
      expect(consumer).toContain('dashboard-page-title');
    }
    // Compact redesign: 22 px at every width, from the page type role.
    expect(css).toContain('--ui-type-page: 1.375rem;');
    expect(css).toMatch(/\.dashboard-page-title\s*\{[\s\S]*?font-size:\s*var\(--ui-type-page\);/);
    expect(css).not.toMatch(/\.dashboard-page-title\s*\{[^}]*font-size:\s*(?:2|2\.65|3)rem/);
  });

  it('does not keep render selectors for removed Total White/Black backgrounds', () => {
    expect(css).not.toMatch(/dashboard-background-total-(white|black)/);
    expect(css).not.toMatch(/profile-background-thumb-total-(white|black)/);
    expect(css).not.toContain('dashboard-wallpaper-');
    expect(css).not.toContain('profile-wallpaper-thumb');
  });

  it('supports system accessibility preferences', () => {
    expect(css).toContain('@media (prefers-contrast: more)');
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('keeps Liquid Glass adaptive to live content with accessible fallbacks', () => {
    expect(css).toContain('.liquid-glass-navigation');
    expect(css).toContain('-webkit-backdrop-filter:');
    expect(css).toContain('backdrop-filter:');
    expect(css).toContain('--ui-glass-navigation-opacity');
    expect(css).toContain('@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px)))');
  });

  it('prevents new components from depending on the legacy profile token namespace', () => {
    const componentSource = readComponentSources(resolve(process.cwd(), 'src/components')).join('\n');
    expect(componentSource).not.toContain('--profile-sheet-');
    expect(css).not.toContain('--profile-sheet-');
  });

  it('keeps top-level content surfaces semantic and separate from floating glass', () => {
    expect(css).toContain('.dashboard-content-surface');
    expect(css).toMatch(/\.dashboard-content-surface[\s\S]*?var\(--ui-surface-secondary\)/);

    const settings = readSource('src/pages/SettingsDashboard.tsx');
    const security = readSource('src/pages/SecurityDashboard.jsx');
    const consumptions = readSource('src/pages/Consumi.tsx');
    const rooms = readSource('src/pages/RoomsDashboard.tsx');

    expect(settings).toContain('dashboard-content-surface');
    expect(settings).not.toMatch(/(?:text|bg|border)-(?:white|black)(?:\/|\b)/);
    expect(security).toContain('dashboard-content-surface');
    expect(security).not.toContain('className="liquid-glass-panel rounded-[26px]');
    expect(consumptions).toContain('dashboard-content-surface');
    expect(rooms).toContain('rooms-surface');
    expect(css).not.toContain('.dashboard-theme-light .rooms-surface');
  });

  it('keeps supporting editor and guided panels on the shared semantic contract', () => {
    const consumptionEditor = readSource('src/components/settings/ConsumptionEditorSidebar.tsx');
    const consumptionEditorCss = readSource('src/components/settings/consumptionEditor.css');
    const guidedSetup = readSource('src/components/settings/GuidedSetupOverlay.tsx');

    // The consumption editor follows the compact redesign: the phone sheet is
    // the shared DetailSheet, and both variants draw solid, tokenised surfaces
    // with 44 px targets instead of the old glass material.
    expect(consumptionEditor).toContain('<DetailSheet');
    expect(consumptionEditor).not.toMatch(/liquid-glass-|glass-button|dashboard-content-surface/);
    expect(consumptionEditor).not.toMatch(/(?:text|bg|border)-(?:white|black)(?:\/|\b)/);
    expect(consumptionEditorCss).toContain('background: var(--ui-surface-primary)');
    expect(consumptionEditorCss).toContain('border-radius: var(--ui-radius-tile)');
    expect(consumptionEditorCss).toContain('height: 2.75rem');
    expect(consumptionEditorCss).toContain('outline: 2px solid var(--ui-focus-ring)');
    expect(consumptionEditorCss).not.toMatch(/backdrop-filter|gradient\(|#[0-9a-f]{3,8}\b|rgba?\(/i);
    expect(guidedSetup).toContain('var(--ui-scrim)');
    expect(guidedSetup).not.toMatch(/bg-black(?:\/|\b)/);
  });

  it('keeps the camera card on semantic structural colors', () => {
    const camera = readSource('src/components/widgets/CameraCard.css');

    expect(camera).toContain('var(--ui-surface-glass)');
    expect(camera).toContain('camera-card__scrim');
  });

  it('does not rely on global Light appearance class-substring corrections', () => {
    expect(css).not.toMatch(/\.dashboard-theme-light\s+\[class\*=/);
  });
});
