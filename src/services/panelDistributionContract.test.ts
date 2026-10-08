import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_URL_PATH, STATIC_URL_PATH } from '../navigation/servedPaths';
import { must } from '../test/must';

const PANEL_ELEMENT_NAME = 'ha-dashboard-builder-panel';
const DEPLOY_SCRIPT = 'scripts/deploy-to-homeassistant.sh';

function readProjectFile(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8');
}

// The file names in a Python tuple of string literals or of constants
// defined in the same source, e.g. CACHE_KEY_FILES = (INDEX_FILE, ...).
function pythonTuple(source: string, name: string) {
  const tuple = source.match(new RegExp(`^${name} = \\(([^)]*)\\)`, 'm'))?.[1] ?? '';
  return tuple
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.match(/^"([^"]*)"$/)?.[1] ?? source.match(new RegExp(`^${item} = "([^"]*)"`, 'm'))?.[1]);
}

function pythonConstant(source: string, name: string) {
  return must(source.match(new RegExp(`^${name} = (.+)$`, 'm'))?.[1], name).trim();
}

describe('Home Assistant panel distribution contract', () => {
  it('keeps the integration aligned with the registered custom element', () => {
    const installation = readProjectFile('docs/installation.md');
    const bridge = readProjectFile('docs/home-assistant-panel-bridge.md');
    const integrationConstants = readProjectFile('custom_components/casaui/const.py');
    const integrationSetup = readProjectFile('custom_components/casaui/__init__.py');
    const viteConfig = readProjectFile('vite.config.ts');

    expect(installation).toContain('You do not need to edit `configuration.yaml`');
    expect(integrationConstants).toContain(`PANEL_WEB_COMPONENT = "${PANEL_ELEMENT_NAME}"`);
    expect(integrationSetup).toContain('await panel_custom.async_register_panel(');
    expect(integrationSetup).toContain('getattr(frontend, "async_panel_exists", None)');
    expect(integrationSetup).not.toContain('if frontend.async_panel_exists(');
    // Same-origin app_url with a version query. The key is read from the
    // deployed files at setup, so a reload after a deploy busts the cache.
    expect(integrationSetup).toContain('"app_url": f"{STATIC_URL_PATH}/index.html?v={build.cache_key}"');
    expect(integrationSetup).toMatch(/await hass\.async_add_executor_job\(\s*read_frontend_build,/);
    expect(bridge).toContain(`customElements.define("${PANEL_ELEMENT_NAME}"`);
    expect(bridge).toContain('"config/area_registry/list"');
    expect(viteConfig).toContain("fileName: 'ha-dashboard-builder-panel.js'");
  });

  it('is distributed through HACS as a release zip of the staged integration', () => {
    // HACS installs casaui.zip from a GitHub release, since the repository
    // does not commit the built frontend.
    const hacs = JSON.parse(readProjectFile('hacs.json')) as Record<string, unknown>;
    expect(hacs).toMatchObject({ name: 'Casa UI', zip_release: true, filename: 'casaui.zip', render_readme: true });
    expect(String(hacs.homeassistant)).toMatch(/^\d{4}\.\d{1,2}\.\d+$/);

    const manifest = JSON.parse(readProjectFile('custom_components/casaui/manifest.json')) as Record<string, unknown>;
    for (const key of ['domain', 'name', 'codeowners', 'documentation', 'issue_tracker', 'iot_class', 'integration_type', 'version']) {
      expect(manifest[key], key).toBeTruthy();
    }
    expect(existsSync(resolve(process.cwd(), 'custom_components/casaui/brand/icon.png'))).toBe(true);

    // The release zips what the staging script stages, the same files a
    // deploy installs.
    const release = readProjectFile('.github/workflows/release.yml');
    expect(release).toContain('bash scripts/stage-integration.sh');
    expect(release).toContain('casaui.zip');
    expect(release).toContain('npm run verify');

    // Installing from source stays possible, with a backup first.
    const deployScript = readProjectFile(DEPLOY_SCRIPT);
    expect(deployScript).toContain('/config/custom_components');
    expect(deployScript).toContain('Backing up the current install');
  });

  it('stages every file of the integration, in a deploy and in a release', () => {
    const integrationDirectory = resolve(process.cwd(), 'custom_components/casaui');
    const shipped = readdirSync(integrationDirectory, { withFileTypes: true })
      .filter((entry) => entry.name !== '__pycache__' && entry.name !== 'frontend')
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
      .map((name) => (name.endsWith('.py') ? '*.py' : name));
    for (const script of [DEPLOY_SCRIPT, 'scripts/stage-integration.sh']) {
      const source = readProjectFile(script);
      for (const name of new Set(shipped)) {
        expect(source, `${script} copies ${name}`).toContain(`custom_components/casaui/${name}`);
      }
    }
  });

  it('checks every deploy and rolls a failed one back', () => {
    const deployScript = readProjectFile(DEPLOY_SCRIPT);
    const frontendFiles = readProjectFile('custom_components/casaui/frontend_files.py');
    const viteConfig = readProjectFile('vite.config.ts');

    // Strict mode, and nothing that could print the Supervisor token.
    expect(deployScript).toContain('set -euo pipefail');
    expect(deployScript).not.toMatch(/^\s*set -[a-z]*x/m);
    // Messages may name the variable, but never expand it (bash) or print
    // the value the helper holds (Python).
    expect(deployScript).not.toMatch(/\b(?:echo|printf)\b[^\n]*\$\{?SUPERVISOR_TOKEN/);
    expect(deployScript).not.toMatch(/\bprint\([^\n]*\bTOKEN\b/);
    // The remote half runs with stdin from /dev/null, so no command it starts
    // can read the rest of the script that ssh feeds to bash.
    expect(deployScript).toContain('main "$@" </dev/null');

    for (const option of ['--build', '--restart', '--dry-run']) {
      expect(deployScript).toContain(option);
    }
    // The exit codes are documented at the top.
    for (const code of [0, 1, 2, 3, 4, 5, 6, 255]) {
      expect(deployScript).toMatch(new RegExp(`^#\\s+${code}\\s{2,}\\S`, 'm'));
    }

    // A backup before the swap, and the failed version kept after a rollback.
    expect(deployScript).toContain('casaui-backup-$STAMP.tar.gz');
    expect(deployScript).toContain('casaui-failed-$STAMP.tar.gz');
    expect(deployScript).toContain('trap on_exit EXIT');

    // The check fetches the frontend from Core itself and every chunk Vite's
    // manifest lists, so the build has to keep emitting that manifest.
    expect(deployScript).toContain('FRONTEND_ORIGIN = "http://homeassistant:8123"');
    expect(deployScript).toContain('".vite", "manifest.json"');
    expect(viteConfig).toMatch(/\bmanifest: true\b/);

    // It expects the cache key the integration registers.
    expect(pythonTuple(deployScript, 'CACHE_KEY_FILES')).toEqual(pythonTuple(frontendFiles, 'CACHE_KEY_FILES'));
    expect(pythonConstant(deployScript, 'CACHE_KEY_HEX_DIGITS')).toBe(
      pythonConstant(frontendFiles, 'CACHE_KEY_HEX_DIGITS'),
    );
    expect(pythonConstant(deployScript, 'STATIC_URL_PATH')).toBe(
      pythonConstant(readProjectFile('custom_components/casaui/const.py'), 'STATIC_URL_PATH'),
    );
    // The app names the same address when it asks how it is running.
    expect(pythonConstant(readProjectFile('custom_components/casaui/const.py'), 'STATIC_URL_PATH')).toBe(
      JSON.stringify(STATIC_URL_PATH),
    );
    // Two addresses, neither inside the other: a page under one is never
    // taken for a page under the other.
    expect(APP_URL_PATH.startsWith(STATIC_URL_PATH)).toBe(false);
    expect(STATIC_URL_PATH.startsWith(APP_URL_PATH)).toBe(false);

    // Each read-only call names a command the integration defines.
    const integrationDirectory = 'custom_components/casaui';
    const integration = readdirSync(resolve(process.cwd(), integrationDirectory))
      .filter((name) => name.endsWith('.py'))
      .map((name) => readProjectFile(`${integrationDirectory}/${name}`))
      .join('\n');
    const readOnlyCalls = deployScript.match(/^READ_ONLY_CALLS = \(([\s\S]*?)^\)/m)?.[1] ?? '';
    const commands = [...new Set([...readOnlyCalls.matchAll(/"type": "(casaui\/[\w/]+)"/g)].map((match) => match[1]))];
    expect(commands).toContain('casaui/radio/stations');
    for (const command of commands) {
      expect(integration).toContain(`"${command}"`);
    }

    // Browser error reports are logged under the name the check sets apart.
    const clientLogPath = `${integrationDirectory}/client_log.py`;
    if (existsSync(resolve(process.cwd(), clientLogPath))) {
      expect(pythonConstant(readProjectFile(clientLogPath), 'FRONTEND_LOGGER_NAME')).toBe(
        pythonConstant(deployScript, 'BROWSER_REPORT_LOGGER'),
      );
    }
  });

  it('keeps the attribution and the notice of changes the licence requires', () => {
    const notice = readProjectFile('NOTICE.md');
    expect(notice).toContain('Mattia2399');
    expect(notice).toContain('modified version');
    expect(notice).toContain('GNU General Public License');
    expect(existsSync(resolve(process.cwd(), 'LICENSE'))).toBe(true);
    expect(existsSync(resolve(process.cwd(), 'THIRD_PARTY_NOTICES.md'))).toBe(true);
  });
});
