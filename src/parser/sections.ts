import type { PageInfo, PageText, SystemId, TileId, TreeNode } from './types';

export const TILES: { id: TileId; label: string }[] = [
  { id: 'shtapik', label: 'Штапик' },
  { id: 'uplotneniya', label: 'Уплотнения' },
  { id: 'armirovanie', label: 'Армирование' },
  { id: 'rasshiriteli', label: 'Расширители' },
  { id: 'ramy', label: 'Рамы' },
  { id: 'stvorki', label: 'Створки' },
  { id: 'impost', label: 'Импост' },
  { id: 'komplektuyushchie', label: 'Комплектующие' },
  { id: 'soediniteli', label: 'Соединители' },
  { id: 'multi', label: 'Мультисистемные' },
  { id: 'rolstavni', label: 'Рольставни' },
  { id: 'arhiv', label: 'Архив' },
  { id: 'laminaciya', label: 'Ламинация' },
  { id: 'ispytaniya', label: 'Испытания и характеристики' },
  { id: 'primery', label: 'Примеры соединений' },
  { id: 'oboznacheniya', label: 'Обозначения' },
];

interface Sec { name: string; label: string; tile: TileId | null; shared: boolean }
const SECTIONS: Sec[] = [
  { name: 'ОСНОВНАЯ КОМБИНАЦИЯ', label: 'Основная комбинация', tile: null, shared: false },
  { name: 'РАМЫ', label: 'Рамы', tile: 'ramy', shared: false },
  { name: 'СТВОРКИ', label: 'Створки', tile: 'stvorki', shared: false },
  { name: 'ИМПОСТ', label: 'Импост', tile: 'impost', shared: false },
  { name: 'КОМПЛЕКТУЮЩИЕ', label: 'Комплектующие', tile: 'komplektuyushchie', shared: false },
  { name: 'ШТАПИК', label: 'Штапик', tile: 'shtapik', shared: true },
  { name: 'УПЛОТНЕНИЯ', label: 'Уплотнения', tile: 'uplotneniya', shared: true },
  { name: 'АРМИРОВАНИЯ', label: 'Армирование', tile: 'armirovanie', shared: true },
  { name: 'СОЕДИНИТЕЛИ', label: 'Соединители', tile: 'soediniteli', shared: true },
  { name: 'РАСШИРИТЕЛИ', label: 'Расширители', tile: 'rasshiriteli', shared: true },
  { name: 'МУЛЬТИСИСТЕМНЫЕ ПРОФИЛИ И КОМПЛЕКТУЮЩИЕ', label: 'Мультисистемные', tile: 'multi', shared: true },
  { name: 'АРХИВ', label: 'Архив', tile: 'arhiv', shared: true },
  { name: 'РОЛЬСТАВНИ', label: 'Рольставни', tile: 'rolstavni', shared: true },
  { name: 'УСЛОВНЫЕ ОБОЗНАЧЕНИЯ', label: 'Условные обозначения', tile: null, shared: true },
  { name: 'ПЕРЕЧЕНЬ АРТИКУЛОВ', label: 'Перечень артикулов', tile: null, shared: true },
];

const SYS_RE = /Профильн\S* систем\S* IVAPER (62|70|74|82)(?!\s*[I:])/;
const ALL_RE = /62\s*I\s*70\s*I\s*74\s*I\s*82/;

function findSection(lines: string[]): Sec | null {
  for (const l of lines) {
    const t = l.trim().toUpperCase();
    const s = SECTIONS.find(x => x.name === t);
    if (s) return s;
  }
  return null;
}

function findSystem(lines: string[]): SystemId | null {
  for (const l of lines) {
    const m = SYS_RE.exec(l);
    if (m) return m[1] as SystemId;
  }
  return null;
}

export function assignSections(pages: PageText[], printed: (string | null)[]): PageInfo[] {
  const out: PageInfo[] = [];
  let sec: Sec | null = null;
  let system: SystemId | null = null;
  for (const [i, p] of pages.entries()) {
    if (p.lines.length > 0) {
      const found = findSection(p.lines);
      const sys = findSystem(p.lines);
      const allHdr = p.lines.some(l => ALL_RE.test(l));
      if (found) sec = found;
      if (sec?.shared) system = 'all';
      else if (sys) system = sys;
      else if (allHdr) system = 'all';
    }
    out.push({
      pdfPage: p.pdfPage,
      printed: printed[i] ?? null,
      system: sec ? system : null,
      section: sec ? sec.label : null,
      tiles: sec?.tile ? [sec.tile] : [],
    });
  }
  return out;
}

export function buildTree(pages: PageInfo[]): TreeNode[] {
  const systems: TreeNode[] = [];
  const shared: TreeNode[] = [];
  for (const p of pages) {
    if (!p.section || !p.system) continue;
    let nodes = shared;
    if (p.system !== 'all') {
      const label = `IVAPER ${p.system}`;
      let node = systems.find(n => n.label === label);
      if (!node) {
        node = { label, pdfPage: p.pdfPage, children: [] };
        systems.push(node);
      }
      nodes = node.children;
    }
    // A page with several sections ("Штульп, Штапик") goes under each of its tiles, not under the printed words.
    const several = p.tiles.length > 1 || p.section.includes(', ');
    for (const section of several ? p.tiles.map(id => TILES.find(t => t.id === id)!.label) : [p.section]) {
      if (!nodes.some(n => n.label === section)) nodes.push({ label: section, pdfPage: p.pdfPage, children: [] });
    }
  }
  return [...systems, ...shared];
}
