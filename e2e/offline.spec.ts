import { test, expect, devices } from '@playwright/test';

async function searchAndOpen(page: import('@playwright/test').Page, q: string) {
  // the first-run Home remounts when the catalog arrives and drops typed text: wait for tiles
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await page.getByPlaceholder('Артикул или название…').fill(q);
  const hit = page.locator('a.hit', { hasText: q }).first();
  await expect(hit).toBeVisible({ timeout: 30_000 });
  return hit;
}

test('works offline after reload: shell, search, viewer with highlight', async ({ page, context }) => {
  await page.goto('/');
  await searchAndOpen(page, '3486'); // catalog downloaded into IndexedDB
  // wait for the service worker to control the page (precache complete)
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  const hit = await searchAndOpen(page, '3486');
  await hit.click();
  const hl = page.locator('.textLayer .hl').first();
  await expect(hl).toBeVisible({ timeout: 30_000 });
  await expect(hl).toContainText('3486');
  await expect(page.locator('.viewer-slot.cur canvas')).toBeVisible();

  // at most 3 canvases while paging forward
  const label = page.locator('.viewer-nav span');
  for (let i = 0; i < 4; i++) {
    const before = await label.textContent();
    await page.getByRole('button', { name: 'Вперёд' }).click();
    await expect(label).not.toHaveText(before!);
    await expect.poll(() => page.locator('.viewer-slot.cur canvas').evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(0);
  }
  // (pdf.js adds its own 300x150 text-measure canvas outside .pdf-page)
  await expect.poll(() => page.locator('.pdf-page canvas').count()).toBeGreaterThanOrEqual(1);
  expect(await page.locator('.pdf-page canvas').count()).toBeLessThanOrEqual(3);
  expect(await page.locator('.pdf-page').count()).toBeLessThanOrEqual(3);
});

test('walk: search, open, bookmark, back, bookmark listed', async ({ page }) => {
  await page.goto('/');
  const hit = await searchAndOpen(page, '3486');
  await hit.click();
  await expect(page.locator('.textLayer .hl').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'В закладки' }).click();
  await page.locator('a.back').click();
  await page.goto('/#/bookmarks');
  await expect(page.locator('.row-wrap a.row').first()).toBeVisible();
});

test.describe('mobile', () => {
  const { defaultBrowserType: _d, ...pixel } = devices['Pixel 5'];
  test.use(pixel);
  test('tiles fit without horizontal scroll', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible({ timeout: 30_000 });
    const over = await page.evaluate(() => {
      const d = document.documentElement;
      const main = document.querySelector('.main')!;
      return { doc: d.scrollWidth - d.clientWidth, main: main.scrollWidth - main.clientWidth };
    });
    expect(over.doc).toBeLessThanOrEqual(0);
    expect(over.main).toBeLessThanOrEqual(0);
  });
});
