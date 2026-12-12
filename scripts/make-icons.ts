// Renders the PWA PNG icons from public/icons/icon.svg with Playwright's Chromium.
// Run: npx tsx scripts/make-icons.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync('public/icons/icon.svg', 'utf8');
const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');

// markFrac: share of the icon side taken by the mark, centered on a white background
const targets = [
  { file: 'icon-192.png', size: 192, markFrac: 0.8 },
  { file: 'icon-512.png', size: 512, markFrac: 0.8 },
  // maskable: keep the mark inside the 80% safe circle
  { file: 'maskable-512.png', size: 512, markFrac: 0.56 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { file, size, markFrac } of targets) {
  const mark = Math.round(size * markFrac);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0;width:${size}px;height:${size}px;background:#fff;display:grid;place-items:center">
       <img src="${src}" width="${mark}" height="${mark}"></body>`,
  );
  await page.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  writeFileSync(`public/icons/${file}`, await page.screenshot({ type: 'png' }));
}
await browser.close();
