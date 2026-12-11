import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildCatalog } from '../src/parser/buildCatalog';
import type { Overrides } from '../src/parser/overrides';
import type { Manifest } from '../src/parser/types';

async function main(): Promise<number> {
  const outIdx = process.argv.indexOf('--out');
  const out = outIdx >= 0 ? process.argv[outIdx + 1] : 'public';
  const pdf = new Uint8Array(readFileSync('catalog/catalog.pdf'));
  const overrides: Overrides = existsSync('catalog/overrides.json')
    ? JSON.parse(readFileSync('catalog/overrides.json', 'utf8'))
    : {};

  const { catalog, issues } = await buildCatalog(pdf, overrides, new Date());
  for (const i of issues) console.log(`${i.level === 'error' ? 'ОШИБКА' : 'Предупреждение'}: ${i.message}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary && issues.length > 0) {
    appendFileSync(summary, '### Сборка каталога\n' + issues.map(i => `- **${i.level}**: ${i.message}`).join('\n') + '\n');
  }
  if (issues.some(i => i.level === 'error')) return 1;

  const dir = join(out, 'data');
  mkdirSync(dir, { recursive: true });
  const catalogFile = `catalog-${catalog.version}.json`;
  const manifest: Manifest = {
    version: catalog.version,
    publishedAt: catalog.publishedAt,
    catalogFile,
    pdfFile: catalog.pdfFile,
    pdfBytes: pdf.byteLength,
  };
  writeFileSync(join(dir, catalogFile), JSON.stringify(catalog));
  writeFileSync(join(dir, catalog.pdfFile), pdf);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Каталог ${catalog.version}: ${catalog.pages.length} стр., ${catalog.articles.length} артикулов -> ${dir}`);
  return 0;
}

main().then(code => process.exit(code), e => { console.error(e); process.exit(1); });
