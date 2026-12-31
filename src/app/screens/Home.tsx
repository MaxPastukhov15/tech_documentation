import { useEffect, useState } from 'preact/hooks';
import type { CatalogData } from '../../parser/types';
import { TILES } from '../../parser/sections';
import { search, type OwnPageText, type SearchHit } from '../search';
import { viewHref, viewOwnHref } from '../router';
import { pageLabel } from '../labels';
import { Thumb, usePauseWhileScrolling } from '../thumbs/Thumb';
import { PreviewLink } from '../preview/PreviewOverlay';

interface Props {
  catalog: CatalogData | null;
  loadOwnText: () => Promise<OwnPageText[]>;
}

export function Home({ catalog, loadOwnText }: Props) {
  const [q, setQ] = useState('');
  const [ownText, setOwnText] = useState<OwnPageText[]>([]);
  usePauseWhileScrolling();

  useEffect(() => {
    let alive = true;
    loadOwnText().then(t => { if (alive) setOwnText(t); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const labelOf = (docId: string, pdfPage: number) => {
    const doc = catalog?.documents.find(d => d.id === docId);
    return doc ? pageLabel(doc, pdfPage) : String(pdfPage);
  };
  const hasQuery = q.trim() !== '';
  const res = hasQuery ? search(q, catalog, ownText) : { catalog: [] as SearchHit[], own: [] as SearchHit[] };
  const tiles = TILES.filter(t => catalog?.documents.some(d => d.pages.some(p => p.tiles.includes(t.id))));

  return (
    <div class="screen">
      <input
        type="search" class="search" placeholder="Артикул или название…" value={q}
        onInput={e => setQ((e.target as HTMLInputElement).value)}
      />
      {hasQuery ? (
        <div>
          {res.catalog.length === 0 && res.own.length === 0 && <p class="note">Ничего не найдено</p>}
          {res.catalog.length > 0 && <h2>Каталог</h2>}
          {res.catalog.map(h => h.kind === 'article' && (
            <PreviewLink
              class="row page hit" key={`${h.article.id}:${h.loc.doc}`}
              doc={h.loc.doc} pdfPage={h.loc.pdfPage} href={viewHref(h.loc.doc, h.loc.pdfPage, { hl: h.article.id })}
            >
              <Thumb doc={h.loc.doc} pdfPage={h.loc.pdfPage} label={h.label} />
              <span class="text">
                <span>
                  {h.article.id} {h.loc.name}
                  {h.loc.system && h.loc.system !== 'all' ? ` · IVAPER ${h.loc.system}` : ''}
                  {` · ${h.label}`}
                  <b class="badge">{h.loc.doc}</b>
                </span>
                {h.loc.alsoOn.length > 0 && (
                  <small>также: {h.loc.alsoOn.map(p => labelOf(h.loc.doc, p)).join(', ')}</small>
                )}
              </span>
            </PreviewLink>
          ))}
          {res.own.length > 0 && <h2>Мои файлы</h2>}
          {res.own.map((h, i) => h.kind === 'own' && (
            <a class="row hit" key={i} href={viewOwnHref(h.fileId, h.pdfPage)}>
              <span>{h.fileName} · стр. {h.pdfPage}</span>
              <small>{h.snippet}</small>
            </a>
          ))}
        </div>
      ) : (
        <div>
          <div class="tiles">
            {tiles.map(t => <a class="tile" key={t.id} href={`#/tile/${t.id}`}>{t.label}</a>)}
            {catalog && <a class="tile" href="#/all">Весь каталог</a>}
          </div>
          {catalog?.documents.map(d => d.tocPdfPage !== undefined && (
            <a class="row" key={d.id} href={viewHref(d.id, d.tocPdfPage)}>Оглавление {d.id}</a>
          ))}
          <a class="row" href="#/bookmarks">★ Закладки · Недавние</a>
          <a class="row" href="#/files">📄 Мои файлы</a>
        </div>
      )}
    </div>
  );
}
