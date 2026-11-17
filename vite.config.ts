import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { localeCatalogsPlugin } from './scripts/localeCatalogsPlugin';
import { buildProductionCsp } from './src/security/contentSecurityPolicy';

const packageMetadata = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

function productionCspPlugin(policy: string): Plugin {
  return {
    name: 'production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")[^"]*("\s*\/?>)/i,
        `$1${policy}$2`,
      );
    },
  };
}

function panelBridgeDistributionPlugin(): Plugin {
  return {
    name: 'panel-bridge-distribution',
    apply: 'build',
    buildStart() {
      const documentation = readFileSync(
        new URL('./docs/home-assistant-panel-bridge.md', import.meta.url),
        'utf8',
      );
      const bridgeSource = documentation.match(/```js\r?\n([\s\S]*?)\r?\n```/)?.[1];
      if (bridgeSource === undefined) {
        this.error('The panel bridge source is missing from docs/home-assistant-panel-bridge.md.');
        return;
      }
      this.emitFile({
        type: 'asset',
        fileName: 'ha-dashboard-builder-panel.js',
        source: `${bridgeSource.trim()}\n`,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const configuredOrigins = (env.VITE_CSP_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return {
  plugins: [
    productionCspPlugin(buildProductionCsp(configuredOrigins)),
    panelBridgeDistributionPlugin(),
    localeCatalogsPlugin(),
    react(),
    tailwindcss(),
  ],
  base: './',
  build: {
    // dist/.vite/manifest.json lists every chunk, including the lazy and
    // language ones that only the JavaScript names. The deploy's health check
    // (scripts/deploy-to-homeassistant.sh) fetches each of them on the host.
    manifest: true,
    rollupOptions: {
      output: {
        // No experimentalMinChunkSize: tried on 2026-11-08 to fold the small
        // shared icon chunks together, it merged lazy pieces (the animation
        // features, a modal) into the shell and made the cold start larger.
        // The small chunks are preloaded in parallel with their parent.
      },
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(packageMetadata.version),
  },
  resolve: {
    preserveSymlinks: true,
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
  },
  };
});
