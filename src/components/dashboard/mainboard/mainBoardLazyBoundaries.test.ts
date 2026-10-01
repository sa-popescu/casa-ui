// @vitest-environment node

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { must } from '../../../test/must';

const boardDir = resolve(process.cwd(), 'src/components/dashboard');
const mainboardDir = resolve(boardDir, 'mainboard');

function readBoardSource(path: string) {
  return readFileSync(resolve(boardDir, path), 'utf8');
}

// The lazy loaders live in one module; the board and its hooks only use them.
const workspacesSource = readBoardSource('mainboard/mainBoardWorkspaces.tsx');
const mainBoardSource = readBoardSource('MainBoard.tsx');
const routesSource = readBoardSource('mainboard/MainBoardRoutes.tsx');

// MainBoard.tsx and everything next to it in mainboard/, tests aside.
const boardFiles = [
  resolve(boardDir, 'MainBoard.tsx'),
  ...readdirSync(mainboardDir)
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => resolve(mainboardDir, name)),
];

function stripExtension(path: string) {
  return path.replace(/\.(tsx?|jsx?)$/, '');
}

// The modules a file imports as values. `import type` is erased at build
// time, so it does not pull a module into the bundle.
function staticValueImports(file: string) {
  const source = readFileSync(file, 'utf8');
  const imports: string[] = [];
  const pattern = /^\s*(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+'([^']+)'/gm;
  for (const match of source.matchAll(pattern)) {
    const specifier = must(match[1], 'the import specifier');
    if (specifier.startsWith('.')) {
      imports.push(stripExtension(resolve(dirname(file), specifier)));
    }
  }
  return imports;
}

function expectNotImportedStatically(modulePath: string) {
  const target = stripExtension(resolve(mainboardDir, modulePath));
  for (const file of boardFiles) {
    expect(staticValueImports(file), `${file} imports ${modulePath}`).not.toContain(target);
  }
}

describe('MainBoard lazy boundaries', () => {
  it('keeps secondary routes out of the initial Home module graph', () => {
    const secondaryModules: [string, string][] = [
      ['loadConsumptionDashboard', '../../../pages/Consumi'],
      ['loadAutomationsBuilder', '../../../pages/AutomationsBuilder'],
      ['loadAppGallery', '../../../pages/AppGallery'],
      ['loadMediaDashboard', '../../../pages/MediaDashboard'],
      ['loadTvPage', '../../../compact/tv/TvPage'],
      ['loadRadioPage', '../../../compact/radio/RadioPage'],
      ['loadMusicLibraryPage', '../../../compact/music/MusicLibraryPage'],
      ['loadRoomsDashboard', '../../../pages/RoomsDashboard'],
      ['loadSecurityDashboard', '../../../pages/SecurityDashboard'],
      ['loadSettingsDashboard', '../../../pages/SettingsDashboard'],
      ['loadConsumptionEditor', '../../settings/ConsumptionEditorSidebar'],
    ];

    for (const [loaderName, modulePath] of secondaryModules) {
      expect(workspacesSource).toContain(`const ${loaderName} = () => import('${modulePath}')`);
      expect(workspacesSource).toContain(`React.lazy(${loaderName})`);
      expectNotImportedStatically(modulePath);
    }
  });

  it('loads the modern profile only while the profile is open', () => {
    expect(workspacesSource).toContain('const loadModernProfilePage = () =>');
    expect(workspacesSource).toContain("import('../../settings/ModernProfilePage').then");
    expect(workspacesSource).toContain('const ModernProfilePage = React.lazy(loadModernProfilePage)');
    expectNotImportedStatically('../../settings/ModernProfilePage');
    // A page in the main area, inside the secondary workspaces' Suspense boundary.
    expect(routesSource).toMatch(
      /<React\.Suspense fallback=\{<SecondaryWorkspaceLoading \/>\}>\s+\{isProfileOpen \? \(/,
    );
    expect(readBoardSource('mainboard/ProfileRoute.tsx')).toContain('presentation="page"');
  });

  it('loads the Settings management container only for nested Settings pages', () => {
    expect(workspacesSource).toContain('const loadSettingsManagementPanel = () =>');
    expect(workspacesSource).toContain("import('../../settings/SettingsManagementPanel').then");
    expect(workspacesSource).toContain(
      'const SettingsManagementPanel = React.lazy(loadSettingsManagementPanel)',
    );
    expectNotImportedStatically('../../settings/SettingsManagementPanel');
  });

  it('edits a card in the compact settings sheet, with no builder panel left', () => {
    for (const file of boardFiles) {
      expect(readFileSync(file, 'utf8')).not.toContain('RightSidebarManager');
    }
    expect(readBoardSource('mainboard/MainBoardSheets.tsx')).toContain('<CardSettingsSheet');
    // Only while editing, and only for a card the layout keeps.
    expect(mainBoardSource).toContain('const cardSettingsWidget =');
  });

  it('loads rare dashboard overlays only when their flows are requested', () => {
    const overlayModules: [string, string][] = [
      ['loadGuidedSetupOverlay', '../../settings/GuidedSetupOverlay'],
      ['loadSecurityAuthModal', '../../security/SecurityAuthModal'],
      ['loadDashboardRecoveryModal', '../DashboardRecoveryModal'],
    ];

    for (const [loaderName, modulePath] of overlayModules) {
      expect(workspacesSource).toContain(`const ${loaderName} = () => import('${modulePath}')`);
      expect(workspacesSource).toContain(`React.lazy(${loaderName})`);
      expectNotImportedStatically(modulePath);
    }

    // The keypad mounts on first use and then stays mounted.
    expect(readBoardSource('mainboard/SecurityQuickAuthLayer.tsx')).toContain(
      'if (!(isQuickSecurityAuthOpen || hasMountedQuickSecurityAuth)) {',
    );
    expect(readBoardSource('mainboard/useSecurityQuickAuthState.ts')).toContain(
      'setHasMountedQuickSecurityAuth(true)',
    );
    expect(readBoardSource('mainboard/EditSessionDialogs.tsx')).toContain('{visibleDashboardRecovery ? (');
  });

  it('prefetches lazy workspaces from navigation intent while delaying visible fallbacks', () => {
    expect(workspacesSource).toContain('function prefetchDashboardWorkspace(path: string)');
    expect(readBoardSource('mainboard/useCompactNavItems.ts')).toContain(
      'onPrefetch: () => prefetchDashboardWorkspace(entry.path)',
    );
    expect(workspacesSource).toContain("import DeferredGlassLoader from '../../ui/DeferredGlassLoader'");
  });

  it('keeps a local Suspense boundary around secondary workspaces', () => {
    expect(routesSource).toContain('<React.Suspense fallback={<SecondaryWorkspaceLoading />}>');
    expect(workspacesSource).toContain("description={t('home.loading.tools')}");
  });
});
