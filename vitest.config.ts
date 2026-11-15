import { defineConfig } from 'vitest/config';
import { localeCatalogsPlugin } from './scripts/localeCatalogsPlugin';

export default defineConfig({
  // The language files, served to tests exactly as to the app.
  plugins: [localeCatalogsPlugin()],
  resolve: {
    preserveSymlinks: true,
  },
  test: {
    environment: 'jsdom',
    css: false,
    globals: false,
    include: ['src/**/*.test.{ts,tsx,js,jsx}'],
    exclude: ['node_modules', 'dist', 'tests/**'],
    // The app downloads one language at a time; tests get every language up front.
    // jsdom has no 2D canvas: the weather scene gets none, without console noise.
    setupFiles: ['src/test/setupCatalogs.ts', 'src/test/setupCanvas.ts'],
  },
});
