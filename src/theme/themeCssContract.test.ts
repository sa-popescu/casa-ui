// @vitest-environment node

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/assets/index.css'), 'utf8');

function readSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

function readSourceFiles(directory: string): Array<{ path: string; text: string }> {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return readSourceFiles(entryPath);
    return /\.(?:ts|tsx|jsx|css)$/.test(entry.name) && !entry.name.includes('.test.')
      ? [{ path: relative(process.cwd(), entryPath).replace(/\\/g, '/'), text: readFileSync(entryPath, 'utf8') }]
      : [];
  });
}

function readComponentSources(directory: string): string[] {
  return readSourceFiles(directory).map((file) => file.text);
}

/** The body of the first rule whose selector list starts with `selector`. */
function ruleBody(selector: string): string {
  const start = css.indexOf(`${selector} {`) >= 0 ? css.indexOf(`${selector} {`) : css.indexOf(`${selector},`);
  if (start < 0) return '';
  const open = css.indexOf('{', start);
  return css.slice(open + 1, css.indexOf('}', open));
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
      'src/pages/rooms/header/RoomsHeader.tsx',
      // Security draws its page title in its header module.
      'src/pages/security/page/SecurityPageHeader.tsx',
      // Settings draws its page title on the hub, which has a module of its own.
      'src/pages/settings/hub/SettingsHubPage.tsx',
      // Consumption draws its page title in its header module.
      'src/pages/consumption/page/ConsumptionHeader.tsx',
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

  it('draws one solid material: no glass, no blur, corners from the tokens', () => {
    // Compact redesign: solid fills, 12 px corners, nothing sampling the page
    // behind it.
    expect(css).toContain('--ui-radius-tile: 0.75rem;');
    expect(css).not.toMatch(/liquid-glass|liquid-segmented|ios-glass-switch|--ui-glass-/);
    expect(css).not.toMatch(/backdrop-filter|backdrop-blur/);
    // The canvas editor and react-grid-layout are gone, and so are their rules.
    expect(css).not.toMatch(/react-grid|react-resizable|editor-theme|runtime-theme|behance/);

    for (const selector of ['.ui-panel', '.ui-control', '.ui-button']) {
      const body = ruleBody(selector);
      expect(body, selector).toContain('background: var(--ui-surface-primary)');
      expect(body, selector).toContain('border-radius: var(--ui-radius-tile)');
    }
    expect(ruleBody('.ui-button')).toContain('min-height: 2.75rem');
    expect(ruleBody('.ui-selected')).toContain('color: var(--ui-accent-text)');
    expect(ruleBody('.ui-icon-button')).toContain('background: var(--ui-surface-secondary)');
    expect(ruleBody('.ui-input')).toContain('background: var(--ui-surface-primary)');
    expect(ruleBody('.segmented-control')).toContain('border-radius: var(--ui-radius-tile)');

    // The older pages' translucent fills are the solid surfaces now.
    expect(css.match(/--ui-surface-glass: var\(--ui-surface-primary\);/g) ?? []).toHaveLength(2);
  });

  it('keeps the page gutters the compact Home uses', () => {
    expect(css).toContain('--app-page-gutter-top: 1.25rem;');
    expect(css).toContain('--app-page-gutter-top: 1.375rem;');
    expect(ruleBody('.dashboard-page-scroll')).toContain(
      'padding: calc(var(--app-safe-top) + var(--app-page-gutter-top)) 1rem 2rem;',
    );
  });

  it('leaves no page on the old glass classes, and the compact skin is gone', () => {
    const files = [
      ...readSourceFiles(resolve(process.cwd(), 'src/components')),
      ...readSourceFiles(resolve(process.cwd(), 'src/compact')),
      ...readSourceFiles(resolve(process.cwd(), 'src/pages')),
      ...readSourceFiles(resolve(process.cwd(), 'src/security')),
    ];

    expect(existsSync(resolve(process.cwd(), 'src/compact/shell/skin.css'))).toBe(false);
    expect(files.filter((file) => file.text.includes('skin.css')).map((file) => file.path)).toEqual([]);
    const offenders = files
      .filter((file) => /liquid-glass|liquid-segmented|ios-glass-switch|glass-icon-button|\bglass-button\b|backdrop-blur|backdrop-filter:\s*blur|backdropClassName/.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('prevents new components from depending on the legacy profile token namespace', () => {
    const componentSource = readComponentSources(resolve(process.cwd(), 'src/components')).join('\n');
    expect(componentSource).not.toContain('--profile-sheet-');
    expect(css).not.toContain('--profile-sheet-');
  });

  it('keeps top-level content surfaces on the solid semantic tokens', () => {
    expect(ruleBody('.dashboard-content-surface')).toContain('background: var(--ui-surface-primary)');
    expect(css).toMatch(/\.dashboard-content-surface-soft\s*\{[^}]*var\(--ui-surface-secondary\)/);
    expect(ruleBody('.rooms-surface')).toContain('border-radius: var(--ui-radius-tile)');
    expect(ruleBody('.media-surface')).toContain('background: var(--ui-surface-primary)');

    // The Settings page entry and the pages and parts it draws from ./settings.
    const settings = [
      readSource('src/pages/SettingsDashboard.tsx'),
      ...readComponentSources(resolve(process.cwd(), 'src/pages/settings')),
    ].join('\n');
    // The Security page entry and the parts it draws from ./security.
    const security = [
      readSource('src/pages/SecurityDashboard.tsx'),
      ...readComponentSources(resolve(process.cwd(), 'src/pages/security')),
    ].join('\n');
    // The Consumption page entry and the sections and panels it draws from ./consumption.
    const consumptions = [
      readSource('src/pages/Consumi.tsx'),
      ...readComponentSources(resolve(process.cwd(), 'src/pages/consumption')),
    ].join('\n');
    const rooms = readSource('src/pages/rooms/sections/RoomTileSection.tsx');

    expect(settings).toContain('dashboard-content-surface');
    expect(settings).not.toMatch(/(?:text|bg|border)-(?:white|black)(?:\/|\b)/);
    expect(security).toContain('dashboard-content-surface');
    expect(security).not.toContain('liquid-glass');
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

    expect(camera).toContain('background: var(--ui-surface-primary)');
    expect(camera).toContain('--camera-radius: var(--ui-radius-tile)');
    expect(camera).not.toMatch(/backdrop-filter|--ui-glass-/);
    expect(camera).toContain('camera-card__scrim');
  });

  it('does not rely on global Light appearance class-substring corrections', () => {
    expect(css).not.toMatch(/\.dashboard-theme-light\s+\[class\*=/);
  });
});
