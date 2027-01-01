import { PDFDocument } from 'pdf-lib';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { buildCatalogSet } from '../../src/parser/buildCatalogSet';

/** Stands for a change of the parser: the inputs stay, the built catalog differs. */
const parser = vi.hoisted(() => ({ section: null as string | null, treeLabel: null as string | null }));
vi.mock('../../src/parser/ivaperDoc', async importOriginal => {
  const real = await importOriginal<typeof import('../../src/parser/ivaperDoc')>();
  return {
    ...real,
    parseIvaperDoc: (...args: Parameters<typeof real.parseIvaperDoc>) => {
      const doc = real.parseIvaperDoc(...args);
      return parser.section === null ? doc : { ...doc, pages: doc.pages.map(p => ({ ...p, section: parser.section })) };
    },
  };
});
vi.mock('../../src/parser/sections', async importOriginal => {
  const real = await importOriginal<typeof import('../../src/parser/sections')>();
  return {
    ...real,
    buildTree: (...args: Parameters<typeof real.buildTree>) => (parser.treeLabel === null
      ? real.buildTree(...args)
      : [{ label: parser.treeLabel, pdfPage: 1, children: [] }]),
  };
});

describe('catalog version', () => {
  let pdf: Uint8Array;
  beforeAll(async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 600]).drawText('page', { x: 20, y: 20, size: 12 });
    pdf = await doc.save();
  });
  beforeEach(() => { parser.section = null; parser.treeLabel = null; });

  const build = async (now = '2026-12-11T10:00:00Z') => (await buildCatalogSet([{
    source: { id: 'a', title: 'A', file: 'a.pdf', layout: 'generic', overrides: 'a.json' }, pdf, overrides: {},
  }], new Date(now))).catalog;

  it('is the same for two builds of the same inputs', async () => {
    const first = await build();
    const second = await build('2027-03-01T00:00:00Z');
    expect(second.publishedAt).not.toBe(first.publishedAt);
    expect(second.version).toBe(first.version);
  });

  it('changes with a page label, the pdf stays', async () => {
    const before = await build();
    parser.section = 'Штульп, Штапик';
    const after = await build();
    expect(after.version).not.toBe(before.version);
    expect(after.documents[0].pdfHash).toBe(before.documents[0].pdfHash);
  });

  it('changes with the tree', async () => {
    const before = await build();
    parser.treeLabel = 'Соединители';
    expect((await build()).version).not.toBe(before.version);
  });
});
