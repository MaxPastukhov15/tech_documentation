import { Fragment } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import type { CatalogData, PageLink } from '../../parser/types';
import { homeOf, indexOf, pageOf, slotFor, titleOf, type Slot } from '../book';
import { loadPdf, type PDFDocumentProxy } from '../pdf';
import type { PdfCache } from '../pdfCache';
import { watchVisibility } from '../visibility';
import { Viewer } from '../viewer/Viewer';
import type { Target, UserStore } from '../userStore';
import { goUp, nextState, replaceEntry, viewHref, viewOwnHref, type Place, type Via } from '../router';
import { crumbsOf } from '../crumbs';
import { createReturnStack } from '../viewer/returnStack';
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

/**
 * The catalog documents the ribbon needs, each as soon as it is open: the 2027 page must not wait
 * for the 30 MB of 2021. Reopened when the app comes back, since the cache may have closed them.
 */
function useDocs(ids: string[], pdfs: Record<string, Blob>, cache: PdfCache) {
  const [docs, setDocs] = useState<Record<string, PDFDocumentProxy>>({});
  const [error, setError] = useState('');
  const blobs = ids.map(id => pdfs[id]);
  useEffect(() => {
    let alive = true;
    let latest = 0;
    setDocs({}); setError('');
    const load = () => {
      const attempt = ++latest;
      for (const id of ids) {
        const blob = pdfs[id];
        (blob ? cache.get(blob) : Promise.reject(new Error('Файл не найден')))
          .then(d => {
            if (!alive || attempt !== latest) return;
            setDocs(old => (old[id] === d ? old : { ...old, [id]: d }));
            setError('');
          })
          .catch(e => { if (alive && attempt === latest) setError(e instanceof Error ? e.message : 'Не удалось открыть файл'); });
      }
    };
    load();
    const unwatch = watchVisibility(load);
    return () => { alive = false; unwatch(); };
  }, [ids.join('|'), ...blobs]);
  return { docs, error };
}

const same = (a: Place, b: Place) => a.doc === b.doc && a.pdfPage === b.pdfPage;

interface CatalogViewProps {
  catalog: CatalogData; pdfs: Record<string, Blob>; pdfCache: PdfCache;
  /** The pages of the ribbon: the whole catalog or one section. */
  slots: Slot[];
  /** The page it is opened at; one of `slots`. */
  at: Place;
  /** The address of a page of this ribbon. */
  href: (s: Place) => string;
  hl?: string; via?: Via; user: UserStore;
}

export function CatalogView({ catalog, pdfs, pdfCache, slots, at, href, hl, via, user }: CatalogViewProps) {
  useThumbsPaused();
  const ids = [...new Set(slots.map(s => s.doc))];
  const { docs, error } = useDocs(ids, pdfs, pdfCache);
  const shown = useRef<Place>(at); // the page on screen: it survives a catalog update
  const [page, setPage] = useState<Place>(at); // the same, for rendering the header
  const { toast, show } = useToast();
  const [stack] = useState(() => createReturnStack(sessionStorage));
  const [back] = useState(() => {
    stack.onEnter(at, via);
    return stack.peek();
  });
  const slotAt = (i: number): Slot => slots[i - 1] ?? slots[0];
  const indexOfPlace = (p: Place) => indexOf(slots, p.doc, p.pdfPage) + 1;
  const opened = Math.max(1, indexOfPlace(at));
  const { cur, show: showPage, forget } = useFollowedPage(
    opened,
    // the highlight belongs to the page the viewer was opened at; `via` tells a reload to keep the chain
    i => withQuery(href(slotAt(i)), same(slotAt(i), at) ? hl : undefined, via),
    i => {
      const d = describe(slotAt(i));
      user.pushRecent(d.target, d.title).catch(() => {});
    },
  );
  if (slots.length === 0) return <p class="note screen">В этой версии каталога нет таких страниц</p>;

  const article = hl ? catalog.articles.find(a => a.id === hl) : undefined;

  const describe = (s: Slot): { target: Target; title: string } => {
    const home = article?.locations.find(l => l.doc === s.doc);
    if (article && home?.pdfPage === s.pdfPage) {
      return {
        target: { source: 'catalog', doc: s.doc, articleId: article.id, pdfPage: s.pdfPage },
        title: `${article.id} ${home.name}`,
      };
    }
    return {
      target: { source: 'catalog', doc: s.doc, printed: pageOf(catalog, s)?.printed ?? undefined, pdfPage: s.pdfPage },
      title: titleOf(catalog, s),
    };
  };

  const follow = (l: PageLink, i: number) => {
    const from = slotAt(i);
    let target: Place | null = null;
    if (l.kind === 'goto') target = slotFor(catalog, from.doc, l.pdfPage);
    else {
      const a = catalog.articles.find(x => x.id === l.articleId);
      if (a) { const h = homeOf(a); target = { doc: h.doc, pdfPage: h.pdfPage }; }
    }
    if (!target) return;
    // "Back" must return to the page the link is on, not the one the viewer was opened at.
    // replaceState (unlike location.replace) fires no hashchange of its own.
    forget();
    history.replaceState(history.state, '', href(from));
    stack.push(from);
    const state = nextState(history.state, { fromLink: true }); // marks an entry that has its source right behind it
    location.hash = viewHref(target.doc, target.pdfPage, { hl: l.kind === 'article' ? l.articleId : undefined, via: 'link' });
    history.replaceState(state, '');
  };

  const goBack = () => {
    // same history as the system "Back"; onEnter on the landing page pops the chain
    if ((history.state as { fromLink?: boolean } | null)?.fromLink) { history.back(); return; }
    // the chain outlived the history (restored session): go there directly
    const to = stack.pop();
    if (to) replaceEntry(viewHref(to.doc, to.pdfPage, { via: 'back' }));
  };

  const info = pageOf(catalog, page);
  const crumbs = info ? crumbsOf(info) : [];
  const withSystem = !!info?.system && info.system !== 'all';
  // each part opens the list one level up; the system "Back" then does not return to the page
  const header = crumbs.length ? crumbs.map((c, n) => (
    <Fragment key={n}>
      {n === 0 ? '' : n === 1 && withSystem ? ' › ' : ', '}
      {c.href
        ? <a href={c.href} onClick={e => { e.preventDefault(); goUp(history, location, c.href!); }}>{c.label}</a>
        : c.label}
    </Fragment>
  )) : 'Каталог';

  if (error) return <p class="error screen">{error}</p>;
  // the page being opened is drawn first: wait for its document only
  if (!docs[at.doc]) return <p class="note screen">Открываем…</p>;
  const first = indexOfPlace(shown.current) || opened;
  return (
    <>
      <Viewer
        slots={slots}
        docs={docs}
        // a catalog update reopens the viewer: it must stay on the page the reader is at
        initialPage={first}
        highlight={article ? (article.numbers.length ? article.numbers : [article.id]) : undefined}
        header={header}
        linksOf={i => catalog.documents.find(d => d.id === slotAt(i).doc)?.links[slotAt(i).pdfPage] ?? []}
        onLink={follow}
        footer={back ? (
          <button class="viewer-return" onClick={goBack}>‹ Вернуться: {titleOf(catalog, back)}</button>
        ) : undefined}
        onPageChange={i => {
          const s = slotAt(i);
          shown.current = s;
          showPage(i);
          setPage(s);
        }}
        onBookmark={() => {
          const d = describe(slotAt(cur.current));
          user.addBookmark(d.target, d.title).then(() => show('Добавлено в закладки'), () => {});
        }}
      />
      {toast}
    </>
  );
}

/** `href` with the highlight and the way the page was reached added to its query. */
function withQuery(href: string, hl?: string, via?: Via): string {
  const q = [hl ? `hl=${encodeURIComponent(hl)}` : '', via ? `via=${via}` : ''].filter(Boolean).join('&');
  if (!q) return href;
  return href + (href.includes('?') ? '&' : '?') + q;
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
