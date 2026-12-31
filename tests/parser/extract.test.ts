import { readFileSync } from 'node:fs';
import { PDFDocument, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';

describe('extractPages', () => {
  it('extracts lines per page', async () => {
    const { pages } = await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')));
    expect(pages).toHaveLength(82);
    expect(pages[0].lines).toEqual([]);
    expect(pages[24].lines).toContain('Профильная система IVAPER 70');
    expect(pages[24].lines.some(l => l.startsWith('1052 Створка дверная'))).toBe(true);
    // lines[0] is the running header "Профильные системы IVAPER 62 I 70 I 74 I 82"
    expect(pages[78].lines[1]).toBe('ПЕРЕЧЕНЬ АРТИКУЛОВ');
  }, 60000);

  it('returns link annotations', async () => {
    const doc = await PDFDocument.create();
    const first = doc.addPage([400, 600]);
    const second = doc.addPage([400, 600]);
    const link = (extra: Record<string, unknown>) =>
      first.node.addAnnot(doc.context.register(
        doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 500, 140, 520], ...extra } as never),
      ));
    link({ Dest: [second.ref, 'XYZ', null, null, null] });
    link({ A: { S: 'URI', URI: PDFString.of('https://example.com') } });
    link({ Dest: PDFString.of('no-such-destination') });

    const { links } = await extractPages(await doc.save());

    expect(links).toEqual([{ pdfPage: 1, destPdfPage: 2, rect: expect.any(Array) }]);
    [0.1, 80 / 600, 0.35, 100 / 600].forEach((v, i) => expect(links[0].rect[i]).toBeCloseTo(v, 5));
  });
});
