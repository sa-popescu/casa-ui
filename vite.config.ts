import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build as esbuild } from 'esbuild';
import { readFileSync } from 'node:fs';
import path from 'path';
import { defineConfig, loadEnv, normalizePath, type Plugin } from 'vite';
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

// MapLibre 6 ships as three ES modules that find each other by relative URL:
// maplibre-gl.mjs imports ./maplibre-gl-shared.mjs and starts its worker from
// ./maplibre-gl-worker.mjs, a name it computes at run time. Bundling would
// break that worker lookup, and bundling the worker separately would ship the
// 0.5 MB shared half twice. So the three files are copied as they are, and the
// one `import('maplibre-gl')` (inside @vis.gl/react-maplibre) is pointed at the
// copy. Chunks live in assets/, hence the path relative to them.
const MAPLIBRE_FILES = ['maplibre-gl.mjs', 'maplibre-gl-shared.mjs', 'maplibre-gl-worker.mjs'];
const MAPLIBRE_VENDOR_DIR = 'assets/vendor/maplibre';
const MAPLIBRE_IMPORT_FROM_CHUNK = './vendor/maplibre/maplibre-gl.mjs';

function maplibreVendorPlugin(): Plugin {
  return {
    name: 'maplibre-vendor',
    apply: 'build',
    generateBundle() {
      for (const fileName of MAPLIBRE_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `${MAPLIBRE_VENDOR_DIR}/${fileName}`,
          source: readFileSync(path.resolve(__dirname, 'node_modules/maplibre-gl/dist', fileName)),
        });
      }
    },
  };
}

// The interface catalogs are written one module per feature, each holding all
// four languages, so importing them puts every language in the entry chunk.
// This plugin evaluates src/i18n/translations.ts in Node and serves:
//   virtual:casa-locale/<locale>  one language, dynamically imported, so each
//                                 becomes its own chunk;
//   virtual:casa-locale/boot      the error screen strings of every language,
//                                 small enough to stay in the entry chunk.
// The source modules stay the single source of truth, and TranslationKey is
// still derived from them at compile time.
const LOCALE_MODULE_PREFIX = 'virtual:casa-locale/';
const RESOLVED_LOCALE_MODULE_PREFIX = '\0casa-ui/locale-';
const TRANSLATIONS_SOURCE = path.resolve(__dirname, 'src/i18n/translations.ts');
const BOOT_MESSAGE_KEY_PREFIX = 'error.';

type EvaluatedCatalogs = {
  catalogs: Record<string, Record<string, string>>;
  inputs: string[];
};

async function evaluateTranslations(): Promise<EvaluatedCatalogs> {
  const result = await esbuild({
    entryPoints: [TRANSLATIONS_SOURCE],
    absWorkingDir: __dirname,
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    metafile: true,
    logLevel: 'silent',
  });
  const source = result.outputFiles[0]?.text;
  if (source === undefined) throw new Error('esbuild produced no output for src/i18n/translations.ts.');
  const namespace = (await import(
    `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
  )) as { TRANSLATIONS?: Record<string, Record<string, string>> };
  if (!namespace.TRANSLATIONS) throw new Error('src/i18n/translations.ts no longer exports TRANSLATIONS.');
  return {
    catalogs: namespace.TRANSLATIONS,
    inputs: Object.keys(result.metafile.inputs).map((input) => normalizePath(path.resolve(__dirname, input))),
  };
}

function pickBootMessages(catalogs: EvaluatedCatalogs['catalogs']) {
  return Object.fromEntries(
    Object.entries(catalogs).map(([locale, catalog]) => [
      locale,
      Object.fromEntries(Object.entries(catalog).filter(([key]) => key.startsWith(BOOT_MESSAGE_KEY_PREFIX))),
    ]),
  );
}

function localeCatalogsPlugin(): Plugin {
  let evaluation: Promise<EvaluatedCatalogs> | null = null;
  return {
    name: 'locale-catalogs',
    resolveId(id) {
      return id.startsWith(LOCALE_MODULE_PREFIX)
        ? RESOLVED_LOCALE_MODULE_PREFIX + id.slice(LOCALE_MODULE_PREFIX.length)
        : null;
    },
    buildStart() {
      evaluation = null;
    },
    watchChange(id) {
      if (/[\\/]src[\\/]i18n[\\/]/.test(id)) evaluation = null;
    },
    async load(id) {
      if (!id.startsWith(RESOLVED_LOCALE_MODULE_PREFIX)) return null;
      const name = id.slice(RESOLVED_LOCALE_MODULE_PREFIX.length);
      evaluation ??= evaluateTranslations();
      let evaluated: EvaluatedCatalogs;
      try {
        evaluated = await evaluation;
      } catch (error) {
        evaluation = null;
        this.error(`Could not evaluate the translation catalogs: ${error instanceof Error ? error.message : String(error)}`);
      }
      // Makes an edited catalog invalidate these modules in the dev server.
      evaluated.inputs.forEach((input) => this.addWatchFile(input));
      const payload = name === 'boot'
        ? pickBootMessages(evaluated.catalogs)
        : Object.hasOwn(evaluated.catalogs, name) ? evaluated.catalogs[name] : undefined;
      if (!payload) this.error(`There is no "${name}" translation catalog.`);
      // A JSON string parses faster than an object literal of this size. The
      // empty map spares the dev server an inline source map of the catalog.
      return {
        code: `export default JSON.parse(${JSON.stringify(JSON.stringify(payload))});\n`,
        map: { mappings: '' },
      };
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
    maplibreVendorPlugin(),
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
      // Only the bare module; the stylesheet import keeps being bundled.
      external: (id) => id === 'maplibre-gl',
      output: {
        paths: { 'maplibre-gl': MAPLIBRE_IMPORT_FROM_CHUNK },
        // No experimentalMinChunkSize: tried on 2026-11-08 to fold the small
        // shared icon chunks together, it merged lazy pieces (the animation
        // features, a modal) into the shell and made the cold start larger.
        // The small chunks are preloaded in parallel with their parent.
      },
    },
  },
  // In development the same relative lookup must work, so MapLibre is served
  // from node_modules as is instead of being pre-bundled into .vite/deps.
  optimizeDeps: {
    exclude: ['maplibre-gl'],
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
