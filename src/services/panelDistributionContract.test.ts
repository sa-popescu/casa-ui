import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PANEL_ELEMENT_NAME = 'ha-dashboard-builder-panel';

function readProjectFile(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8');
}

describe('Home Assistant panel distribution contract', () => {
  it('keeps the integration aligned with the registered custom element', () => {
    const installation = readProjectFile('docs/installation-beta.md');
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

  it('is installed locally rather than through HACS', () => {
    // The fork is deployed by scripts/deploy-to-homeassistant.sh. A HACS
    // manifest reappearing would mean the integration can be overwritten by an
    // automatic update, which is exactly what this project moved away from.
    expect(existsSync(resolve(process.cwd(), 'hacs.json'))).toBe(false);

    const deployScript = readProjectFile('scripts/deploy-to-homeassistant.sh');
    expect(deployScript).toContain('/config/custom_components');
    expect(deployScript).toContain('Backing up the current install');
  });

  it('keeps the upstream attribution the licence requires', () => {
    const notice = readProjectFile('NOTICE.md');
    expect(notice).toContain('Mattia2399/DomusUI');
    expect(notice).toContain('GNU General Public License');
    expect(existsSync(resolve(process.cwd(), 'LICENSE'))).toBe(true);
  });
});
