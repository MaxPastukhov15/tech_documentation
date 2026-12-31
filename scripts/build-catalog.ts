import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildCatalogSet, type DocInput } from '../src/parser/buildCatalogSet';
import type { Overrides } from '../src/parser/overrides';
import type { DocSource, Manifest } from '../src/parser/types';

function readInput(source: DocSource): DocInput {
  const overridesPath = join('catalog', source.overrides);
  const overrides: Overrides = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, 'utf8')) : {};
  return { source, pdf: new Uint8Array(readFileSync(join('catalog', source.file))), overrides };
}

async function main(): Promise<number> {
  const outIdx = process.argv.indexOf('--out');
  const out = outIdx >= 0 ? process.argv[outIdx + 1] : 'public';
  const sources: DocSource[] = JSON.parse(readFileSync('catalog/documents.json', 'utf8'));
  const inputs = sources.map(readInput);

  const { catalog, issues } = await buildCatalogSet(inputs, new Date());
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
    pdfs: catalog.documents.map(d => ({ doc: d.id, file: d.pdfFile, bytes: d.pdfBytes, hash: d.pdfHash })),
  };
  writeFileSync(join(dir, catalogFile), JSON.stringify(catalog));
  catalog.documents.forEach((d, i) => writeFileSync(join(dir, d.pdfFile), inputs[i].pdf));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const pages = catalog.documents.map(d => `${d.id} ${d.pages.length} стр.`).join(', ');
  console.log(`Каталог ${catalog.version}: ${pages}; ${catalog.articles.length} артикулов`);
  return 0;
}

main().then(code => process.exit(code), e => { console.error(e); process.exit(1); });
