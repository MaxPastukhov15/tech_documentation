import { useEffect, useRef, useState } from 'preact/hooks';
import type { CatalogData } from '../../parser/types';
import { loadPdf, type PDFDocumentProxy } from '../pdf';
import { Viewer } from '../viewer/Viewer';
import type { Target, UserStore } from '../userStore';
import type { Via } from '../router';
import { pageLabel } from '../labels';

function usePdf(getBlob: () => Promise<Blob | null>, deps: unknown[]) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let opened: PDFDocumentProxy | null = null;
    setDoc(null); setError('');
    getBlob()
      .then(async b => {
        if (!b) throw new Error('Файл не найден');
        const d = await loadPdf(b);
        if (!alive) { d.loadingTask.destroy(); return; }
        opened = d;
        setDoc(d);
      })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Не удалось открыть файл'); });
    return () => { alive = false; opened?.loadingTask.destroy(); };
  }, deps);
  return { doc, error };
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

interface CatalogViewProps {
  catalog: CatalogData; pdfs: Record<string, Blob>; doc: string; pdfPage: number;
  hl?: string; via?: Via; user: UserStore;
}

export function CatalogView({ catalog, pdfs, doc, pdfPage, hl, user }: CatalogViewProps) {
  const docInfo = catalog.documents.find(d => d.id === doc);
  const blob = pdfs[doc] ?? null;
  const { doc: pdf, error } = usePdf(async () => blob, [blob]);
  const [cur, setCur] = useState(pdfPage);
  const { toast, show } = useToast();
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

  const i = info(cur);
  const header = [i?.system && i.system !== 'all' ? `IVAPER ${i.system}` : '', i?.section ?? '']
    .filter(Boolean).join(' › ');

  if (error) return <p class="error screen">{error}</p>;
  if (!pdf) return <p class="note screen">Открываем…</p>;
  return (
    <>
      <Viewer
        doc={pdf}
        pageCount={docInfo.pages.length}
        initialPage={pdfPage}
        highlight={article ? (article.numbers.length ? article.numbers : [article.id]) : undefined}
        header={header || undefined}
        tag={doc}
        labelOf={labelOf}
        onPageChange={p => {
          setCur(p);
          const d = describe(p);
          user.pushRecent(d.target, d.title).catch(() => {});
        }}
        onBookmark={() => {
          const d = describe(cur);
          user.addBookmark(d.target, d.title).then(() => show('Добавлено в закладки'), () => {});
        }}
      />
      {toast}
    </>
  );
}

interface OwnViewProps { fileId: string; pdfPage: number; user: UserStore }

export function OwnView({ fileId, pdfPage, user }: OwnViewProps) {
  const { doc, error } = usePdf(() => user.getOwnFile(fileId), [fileId]);
  const [name, setName] = useState('');
  const { toast, show } = useToast();
  const cur = useRef(pdfPage);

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
        doc={doc}
        pageCount={doc.numPages}
        initialPage={pdfPage}
        header={name || undefined}
        labelOf={p => `стр. ${p}`}
        onPageChange={p => {
          cur.current = p;
          const d = describe(p);
          user.pushRecent(d.target, d.title).catch(() => {});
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
