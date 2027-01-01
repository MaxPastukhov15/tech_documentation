import { Fragment } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import type { CatalogData, PageLink } from '../../parser/types';
import { articleHomesOf, resolveArticleLink, type ArticleHomes } from '../../parser/pageLinks';
import { loadPdf, type PDFDocumentProxy } from '../pdf';
import type { PdfCache } from '../pdfCache';
import { watchVisibility } from '../visibility';
import { Viewer } from '../viewer/Viewer';
import type { Target, UserStore } from '../userStore';
import { goUp, nextState, replaceEntry, viewHref, viewOwnHref, type Via } from '../router';
import { crumbsOf } from '../crumbs';
import { createReturnStack } from '../viewer/returnStack';
import { pageLabel } from '../labels';
import { holdThumbs, ThumbContext } from '../thumbs/Thumb';

/** `owned`: the document is this screen's own and is closed on leaving (catalog ones belong to the cache). */
function usePdf(
  getBlob: () => Promise<Blob | null>, open: (blob: Blob) => Promise<PDFDocumentProxy>, deps: unknown[], owned = false,
) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let opened: PDFDocumentProxy | null = null;
    let latest = 0;
    setDoc(null); setError('');
    const load = () => {
      const attempt = ++latest;
      getBlob()
        .then(async b => {
          if (!b) throw new Error('Файл не найден');
          const d = await open(b);
          if (!alive) { if (owned) d.loadingTask.destroy(); return; }
          if (attempt !== latest) return;
          opened = d;
          setDoc(d); // the same document as before changes nothing
          setError(''); // an earlier attempt may have failed
        })
        .catch(e => { if (alive && attempt === latest) setError(e instanceof Error ? e.message : 'Не удалось открыть файл'); });
    };
    load();
    // the cache may have closed the document while the app was away; the old one stays on screen meanwhile
    const unwatch = owned ? undefined : watchVisibility(load);
    return () => { alive = false; unwatch?.(); if (owned) opened?.loadingTask.destroy(); };
  }, deps);
  return { doc, error };
}

/** The background thumbnail queue does not work while a viewer is open. */
function useThumbsPaused() {
  const thumbs = useContext(ThumbContext);
  useEffect(() => (thumbs ? holdThumbs(thumbs) : undefined), [thumbs]);
}

function useToast() {
  const [msg, setMsg] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const show = (m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(''), 2000);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast: msg ? <div class="toast" role="status">{msg}</div> : null, show };
}

const SETTLE_MS = 500;

/**
 * The page on screen. The address and «Недавние» follow it once the scrolling stops: a fling passes
 * dozens of pages, and Safari refuses more than 100 history writes in 30 s.
 */
function useFollowedPage(opened: number, href: (p: number) => string, remember: (p: number) => void) {
  const cur = useRef(opened);
  const timer = useRef<number | undefined>(undefined);
  const first = useRef(true);
  const url = useRef(location.hash); // the address of this entry, as last seen
  const pending = useRef<(() => void) | undefined>(undefined);
  const save = useRef({ href, remember });
  save.current = { href, remember };
  const forget = () => { clearTimeout(timer.current); pending.current = undefined; };
  useEffect(() => () => {
    // the next screen already has the address: only «Недавние» may still be written
    url.current = '';
    const run = pending.current;
    forget();
    run?.();
  }, []);
  const show = (p: number) => {
    const moved = p !== cur.current;
    cur.current = p;
    if (first.current) { first.current = false; save.current.remember(p); return; }
    if (!moved && !pending.current) return;
    forget();
    pending.current = () => {
      save.current.remember(p);
      if (location.hash !== url.current) return;
      history.replaceState(history.state, '', save.current.href(p));
      url.current = location.hash;
    };
    timer.current = window.setTimeout(() => {
      const run = pending.current;
      forget();
      run?.();
    }, SETTLE_MS);
  };
  return { cur, show, forget };
}

const homesCache = new WeakMap<CatalogData, ArticleHomes>();

function homesOf(catalog: CatalogData): ArticleHomes {
  let homes = homesCache.get(catalog);
  if (!homes) homesCache.set(catalog, (homes = articleHomesOf(catalog.articles, catalog.documents.map(d => d.id))));
  return homes;
}

interface CatalogViewProps {
  catalog: CatalogData; pdfs: Record<string, Blob>; pdfCache: PdfCache; doc: string; pdfPage: number;
  hl?: string; via?: Via; user: UserStore;
}

export function CatalogView({ catalog, pdfs, pdfCache, doc, pdfPage, hl, via, user }: CatalogViewProps) {
  useThumbsPaused();
  const docInfo = catalog.documents.find(d => d.id === doc);
  const blob = pdfs[doc] ?? null;
  const { doc: pdf, error } = usePdf(async () => blob, pdfCache.get, [blob]);
  const [page, setPage] = useState(pdfPage); // the page on screen, for rendering the header
  const { toast, show } = useToast();
  const [stack] = useState(() => createReturnStack(sessionStorage));
  const [back] = useState(() => {
    stack.onEnter({ doc, pdfPage }, via);
    return stack.peek();
  });
  const { cur, show: showPage, forget } = useFollowedPage(
    pdfPage,
    // the highlight belongs to the page the viewer was opened at; `via` tells a reload to keep the chain
    p => viewHref(doc, p, { hl: p === pdfPage ? hl : undefined, via }),
    p => {
      const d = describe(p);
      user.pushRecent(d.target, d.title).catch(() => {});
    },
  );
  if (!docInfo) return <p class="error screen">Документ не найден</p>;

  const article = hl ? catalog.articles.find(a => a.id === hl) : undefined;
  const home = article?.locations.find(l => l.doc === doc);
  const info = (p: number) => docInfo.pages.find(x => x.pdfPage === p);
  const labelOf = (p: number) => pageLabel(docInfo, p);

  const describe = (p: number): { target: Target; title: string } => {
    const i = info(p);
    if (article && home?.pdfPage === p) {
      return {
        target: { source: 'catalog', doc, articleId: article.id, pdfPage: p },
        title: `${article.id} ${home.name}`,
      };
    }
    return {
      target: { source: 'catalog', doc, printed: i?.printed ?? undefined, pdfPage: p },
      title: `${labelOf(p)}${i?.section ? ` — ${i.section}` : ''}`,
    };
  };

  const follow = (l: PageLink, from: number) => {
    const target = l.kind === 'goto'
      ? { doc, pdfPage: l.pdfPage }
      : resolveArticleLink(l.articleId, doc, homesOf(catalog));
    if (!target) return;
    // "Back" must return to the page the link is on, not the one the viewer was opened at.
    // replaceState (unlike location.replace) fires no hashchange of its own.
    forget();
    history.replaceState(history.state, '', viewHref(doc, from));
    stack.push({ doc, pdfPage: from });
    const state = nextState(history.state, { fromLink: true }); // marks an entry that has its source right behind it
    location.hash = viewHref(target.doc, target.pdfPage, { hl: l.kind === 'article' ? l.articleId : undefined, via: 'link' });
    history.replaceState(state, '');
  };

  const backDoc = back && catalog.documents.find(d => d.id === back.doc);
  const goBack = () => {
    // same history as the system "Back"; onEnter on the landing page pops the chain
    if ((history.state as { fromLink?: boolean } | null)?.fromLink) { history.back(); return; }
    // the chain outlived the history (restored session): go there directly
    const to = stack.pop();
    if (to) replaceEntry(viewHref(to.doc, to.pdfPage, { via: 'back' }));
  };

  const i = info(page);
  const crumbs = i ? crumbsOf(i) : [];
  const withSystem = !!i?.system && i.system !== 'all';
  // each part opens the list one level up; the system "Back" then does not return to the page
  const header = crumbs.map((c, n) => (
    <Fragment key={n}>
      {n === 0 ? '' : n === 1 && withSystem ? ' › ' : ', '}
      {c.href
        ? <a href={c.href} onClick={e => { e.preventDefault(); goUp(history, location, c.href!); }}>{c.label}</a>
        : c.label}
    </Fragment>
  ));

  if (error) return <p class="error screen">{error}</p>;
  if (!pdf) return <p class="note screen">Открываем…</p>;
  return (
    <>
      <Viewer
        slots={docInfo.pages.map(x => ({ doc, pdfPage: x.pdfPage }))}
        docs={{ [doc]: pdf }}
        // a catalog update reopens the viewer: it must stay on the page the reader is at
        initialPage={cur.current}
        highlight={article ? (article.numbers.length ? article.numbers : [article.id]) : undefined}
        header={crumbs.length ? header : undefined}
        labelOf={labelOf}
        linksOf={p => docInfo.links[p] ?? []}
        onLink={follow}
        footer={back && backDoc ? (
          <button class="viewer-return" onClick={goBack}>
            ‹ Вернуться к {pageLabel(backDoc, back.pdfPage)}{back.doc === doc ? '' : ` (${back.doc})`}
          </button>
        ) : undefined}
        onPageChange={p => {
          showPage(p);
          setPage(p);
        }}
        onBookmark={() => {
          const d = describe(cur.current);
          user.addBookmark(d.target, d.title).then(() => show('Добавлено в закладки'), () => {});
        }}
      />
      {toast}
    </>
  );
}

interface OwnViewProps { fileId: string; pdfPage: number; user: UserStore }

export function OwnView({ fileId, pdfPage, user }: OwnViewProps) {
  useThumbsPaused();
  const { doc, error } = usePdf(() => user.getOwnFile(fileId), loadPdf, [fileId], true);
  const [name, setName] = useState('');
  const { toast, show } = useToast();
  const { cur, show: showPage } = useFollowedPage(
    pdfPage,
    p => viewOwnHref(fileId, p),
    p => {
      const d = describe(p);
      user.pushRecent(d.target, d.title).catch(() => {});
    },
  );

  useEffect(() => {
    user.listOwnFiles().then(fs => setName(fs.find(f => f.id === fileId)?.name ?? '')).catch(() => {});
  }, [fileId]);

  const describe = (p: number) => ({
    target: { source: 'own', fileId, pdfPage: p } as Target,
    title: `${name || 'Мой файл'} · стр. ${p}`,
  });

  if (error) return <p class="error screen">{error}</p>;
  if (!doc) return <p class="note screen">Открываем…</p>;
  return (
    <>
      <Viewer
        slots={Array.from({ length: doc.numPages }, (_, i) => ({ doc: 'own', pdfPage: i + 1 }))}
        docs={{ own: doc }}
        initialPage={pdfPage}
        header={name || undefined}
        labelOf={p => `стр. ${p}`}
        onPageChange={showPage}
        onBookmark={() => {
          const d = describe(cur.current);
          user.addBookmark(d.target, d.title).then(() => show('Добавлено в закладки'), () => {});
        }}
      />
      {toast}
    </>
  );
}
