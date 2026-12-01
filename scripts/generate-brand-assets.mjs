import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const svg = await readFile(path.resolve('brand/icon.svg'), 'utf8');
const fullBleedSvg = await readFile(path.resolve('brand/icon-fullbleed.svg'), 'utf8');
// CASAUI_CHROMIUM points at a browser build other than Playwright's own.
const browser = await chromium.launch(
  process.env.CASAUI_CHROMIUM ? { executablePath: process.env.CASAUI_CHROMIUM } : {},
);

async function renderIcon(size, outputPath, source = svg) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`,
  );
  await page.locator('svg').screenshot({ path: path.resolve(outputPath), omitBackground: true });
  await page.close();
}

await renderIcon(256, 'brand/icon.png');
await renderIcon(512, 'brand/icon@2x.png');
// The installed app's icons (public/app.webmanifest and the iOS home screen).
await renderIcon(192, 'public/icons/icon-192.png');
await renderIcon(256, 'public/icons/icon-256.png');
await renderIcon(512, 'public/icons/icon-512.png');
await renderIcon(512, 'public/icons/icon-maskable-512.png', fullBleedSvg);
await renderIcon(180, 'public/icons/apple-touch-icon.png', fullBleedSvg);
await browser.close();

const integrationBrandDirectory = path.resolve(
  'custom_components/casaui/brand',
);
await mkdir(integrationBrandDirectory, { recursive: true });
await copyFile(
  path.resolve('brand/icon.png'),
  path.join(integrationBrandDirectory, 'icon.png'),
);
await copyFile(
  path.resolve('brand/icon@2x.png'),
  path.join(integrationBrandDirectory, 'icon@2x.png'),
);

console.log('Generated 1x/2x brand icons for the repository and integration');
