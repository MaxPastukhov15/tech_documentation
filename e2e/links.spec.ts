import { test, expect, devices } from '@playwright/test';

// a phone-sized page: links are closest to each other there
const { defaultBrowserType: _d, ...pixel } = devices['Pixel 5'];
test.use(pixel);

test('each link centre hits its own button', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.locator('.tile').first()).toBeVisible({ timeout: 60_000 });
  // the 2021 table of contents and the pages with the most links of every document
  const pages = await page.evaluate(async () => {
    const manifest = await (await fetch('./data/manifest.json')).json();
    const catalog = await (await fetch(`./data/${manifest.catalogFile}`)).json();
    return catalog.documents.flatMap((d: { id: string; tocPdfPage?: number; links: Record<string, unknown[]> }) => {
      const dense = Object.entries(d.links).sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(e => Number(e[0]));
      return [...new Set([...(d.tocPdfPage ? [d.tocPdfPage] : []), ...dense])].map(p => ({ doc: d.id, page: p, links: d.links[p].length }));
    });
  });

  let checked = 0;
  const wrong: string[] = [];
  let enlarged = 0;
  for (const p of pages) {
    await page.goto(`/#/view/${p.doc}/${p.page}`);
    const buttons = page.locator('.viewer-slot.cur .linkLayer button');
    await expect(buttons).toHaveCount(p.links, { timeout: 30_000 });
    // the text layer is filled after the page got its final size
    await expect(page.locator('.viewer-slot.cur .textLayer span').first()).toBeAttached({ timeout: 30_000 });
    const result = await buttons.evaluateAll(all => {
      let gapHits = 0;
      const missed: number[] = [];
      all.forEach((b, i) => {
        b.scrollIntoView({ block: 'center', inline: 'center' });
        const r = b.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        if (document.elementFromPoint(x, y) !== b) missed.push(i);
        // just outside the visible rect, still inside the 32px hit area
        if (r.height < 28 && [y - 14, y + 14].some(py => document.elementFromPoint(x, py) === b)) gapHits++;
      });
      return { missed, gapHits };
    });
    checked += p.links;
    enlarged += result.gapHits;
    if (result.missed.length) wrong.push(`${p.doc}/${p.page}: ${result.missed.length} of ${p.links}`);
  }
  console.log(`checked ${checked} links on ${pages.length} pages, ${enlarged} take taps outside their rect`);
  expect(wrong).toEqual([]);
  expect(enlarged).toBeGreaterThan(0);
});
