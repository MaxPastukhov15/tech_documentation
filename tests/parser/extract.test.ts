import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';

describe('extractPages', () => {
  it('extracts lines per page', async () => {
    const pages = await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')));
    expect(pages).toHaveLength(82);
    expect(pages[0].lines).toEqual([]);
    expect(pages[24].lines).toContain('Профильная система IVAPER 70');
    expect(pages[24].lines.some(l => l.startsWith('1052 Створка дверная'))).toBe(true);
    // lines[0] is the running header "Профильные системы IVAPER 62 I 70 I 74 I 82"
    expect(pages[78].lines[1]).toBe('ПЕРЕЧЕНЬ АРТИКУЛОВ');
  }, 60000);
});
