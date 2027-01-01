import { readFileSync, writeFileSync } from 'node:fs';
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

  // at most 4 canvases while scrolling forward
  for (let i = 0; i < 6; i++) {
    const before = await current(page);
    await scrollPages(page, 1);
    await expect.poll(() => current(page)).toBe(before + 1);
    await expect.poll(() => page.locator('.viewer-slot.cur canvas').evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(0);
  }
  // (pdf.js adds its own 300x150 text-measure canvas outside .pdf-page)
  await expect.poll(() => page.locator('.pdf-page canvas').count()).toBeGreaterThanOrEqual(1);
  expect(await page.locator('.pdf-page canvas').count()).toBeLessThanOrEqual(4);
  expect(await page.locator('.pdf-page').count()).toBeLessThanOrEqual(4);
});

/** The place of the page in the middle of the ribbon, from 0. */
async function current(page: import('@playwright/test').Page) {
  return page.locator('.viewer-slot').evaluateAll(all => all.findIndex(s => s.classList.contains('cur')));
}

/** Moves the ribbon by whole pages, as a finger would. */
async function scrollPages(page: import('@playwright/test').Page, n: number) {
  await page.locator('.viewer-body').evaluate((body, n) => {
    body.scrollTop += n * (body.querySelector('.viewer-slot.cur')!.getBoundingClientRect().height + 8);
  }, n);
}

/** Loads the app, waits for the catalog and the service worker, then cuts the network. */
async function goOffline(page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext) {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
}

/** Home -> «Импост» -> IVAPER 70: the ribbon of that section, at its first page (page 33 of 2027). */
async function openImpost70(page: import('@playwright/test').Page) {
  await page.locator('.tile', { hasText: 'Импост' }).click();
  await page.locator('a.row', { hasText: 'IVAPER 70' }).click();
  await expect(page.locator('.viewer-slot.cur canvas')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.viewer-bar .path')).toHaveText('IVAPER 70 › Импост');
}

test('a tile opens its pages as a ribbon, without page numbers or document marks', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await openImpost70(page);
  await expect(page.locator('a.row.page')).toHaveCount(0);
  await expect(page.locator('.viewer .badge')).toHaveCount(0);
  await expect(page.locator('.viewer-bar')).not.toContainText(/стр\.|2021|2027/);
});

test('offline: the next page of Импост 70, tap 1702, return by button and by system back', async ({ page, context }) => {
  await goOffline(page, context);
  await openImpost70(page);
  await page.locator('.viewer-body').hover();
  await page.mouse.wheel(0, (await page.locator('.viewer-slot.cur').boundingBox())!.height + 8);
  await expect(page).toHaveURL(/#\/tile\/impost\/70\?at=2027:27$/);
  const onRibbon = page.url();

  const link = page.locator('.viewer-slot.cur .linkLayer button[aria-label="Артикул 1702"]');
  const back = page.getByRole('button', { name: /^‹ Вернуться: Импост/ });
  const follow = async () => {
    await expect(page.locator('.viewer-slot.cur .textLayer span').first()).toBeAttached({ timeout: 30_000 });
    await link.first().click();
    // 1702 is in 2027: the whole catalog opens at its page there
    await expect(page).toHaveURL(/#\/view\/2027\/47\?hl=1702&via=link$/);
    await expect(page.locator('.viewer-slot.cur .textLayer .hl').first()).toContainText('1702', { timeout: 30_000 });
    await expect(back).toBeVisible();
  };

  await follow();
  await back.click();
  await expect(page).toHaveURL(onRibbon);
  await expect(back).toHaveCount(0);

  await follow();
  await page.goBack();
  await expect(page).toHaveURL(onRibbon);
  await expect(back).toHaveCount(0);
});

test('scrolling a section ribbon updates the address, not the history', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await page.locator('.tile', { hasText: 'Импост' }).click();
  const list = page.url();
  await page.locator('a.row', { hasText: 'IVAPER 70' }).click();
  await expect(page.locator('.viewer-slot.cur canvas')).toBeVisible({ timeout: 30_000 });
  const entries = await page.evaluate(() => history.length);

  await page.locator('.viewer-body').hover();
  await page.mouse.wheel(0, (await page.locator('.viewer-slot.cur').boundingBox())!.height + 8);
  await expect(page).toHaveURL(/#\/tile\/impost\/70\?at=2027:27$/);
  expect(await page.evaluate(() => history.length)).toBe(entries);

  await page.reload();
  await expect(page.locator('.viewer-slot.cur canvas')).toBeVisible({ timeout: 30_000 });
  expect(await current(page)).toBe(1);

  await page.goBack();
  await expect(page).toHaveURL(list);
});

test('long press on a search hit opens preview', async ({ page }) => {
  await page.goto('/');
  const row = await searchAndOpen(page, '3486');
  const list = page.url();
  const preview = page.getByRole('dialog', { name: 'Предпросмотр страницы' });
  const hold = async () => {
    await row.hover();
    await page.mouse.down();
    await expect(preview).toBeVisible();
    await page.mouse.up();
    await expect(preview.locator('canvas')).toBeVisible({ timeout: 30_000 });
    expect(page.url()).toBe(list); // the release did not follow the row
  };

  await hold();
  await page.goBack();
  await expect(preview).toHaveCount(0);
  expect(page.url()).toBe(list);

  await hold();
  await preview.locator('.preview-page').click();
  await expect(page).toHaveURL(/#\/view\/2027\/\d+\?hl=3486$/);
  await expect(preview).toHaveCount(0);
});

test('home button does not lead back into the catalog', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await openImpost70(page);

  await page.locator('a.back').click();
  await expect(page).toHaveURL(/\/(#\/)?$/);
  await expect(page.locator('.tile').first()).toBeVisible();

  await page.goBack();
  expect(page.url()).not.toContain('#/tile/impost/70');
});

test('the path above a page opens the list of systems of its section', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await openImpost70(page);
  await page.locator('.viewer-bar .path a', { hasText: 'Импост' }).click();
  await expect(page).toHaveURL(/#\/tile\/impost$/);
  await expect(page.locator('a.row', { hasText: 'IVAPER 70' })).toBeVisible();
});

test('fresh install shows no update banner', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect(page.getByText('Доступна новая версия приложения')).toHaveCount(0);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Доступна новая версия приложения')).toHaveCount(0);
});

test('a new version waits, «Обновить» reloads the page on it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });

  // "deploy" a new version into the served dist/: another title and its new precache revision
  const html = readFileSync('dist/index.html', 'utf8');
  const sw = readFileSync('dist/sw.js', 'utf8');
  const revision = /(url:"index\.html",revision:")[^"]*/;
  expect(sw).toMatch(revision);
  try {
    writeFileSync('dist/index.html', html.replace(/<title>[^<]*/, '<title>Новая версия'));
    writeFileSync('dist/sw.js', sw.replace(revision, '$1e2e-new-version'));

    await page.locator('a.gear').click();
    await page.getByRole('button', { name: 'Проверить обновления' }).click();
    await expect(page.getByText('Есть новая версия приложения')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Обновить', exact: true })).toBeVisible();
    await expect(page).not.toHaveTitle('Новая версия'); // nothing reloads by itself

    await page.locator('a.back').click();
    await expect(page.getByText('Доступна новая версия приложения')).toBeVisible();
    await page.getByRole('button', { name: 'Обновить', exact: true }).click();
    await expect(page).toHaveTitle('Новая версия', { timeout: 30_000 });
    await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Доступна новая версия приложения')).toHaveCount(0);
    await page.locator('a.gear').click();
    await expect(page.locator('table.status tr', { hasText: 'Приложение' })).toContainText('обновлено');
  } finally {
    writeFileSync('dist/index.html', html);
    writeFileSync('dist/sw.js', sw);
  }
});

test('the installed app is named for both documents', async ({ request }) => {
  const manifest = await (await request.get('./manifest.webmanifest')).json();
  expect(manifest.name).toBe('Каталог IVAPER');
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
