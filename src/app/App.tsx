import { useEffect, useRef, useState } from 'preact/hooks';
import type { CatalogData } from '../parser/types';
import type { CatalogStore } from './catalogStore';
import type { UserStore } from './userStore';
import type { ThumbStore } from './thumbs/thumbStore';
import type { AppUpdate, AppUpdateResult } from './appUpdate';
import { createThumbService, type ThumbService } from './thumbs/thumbService';
import { PreviewProvider } from './preview/PreviewOverlay';
import { createPdfCache } from './pdfCache';
import { watchVisibility } from './visibility';
import { holdThumbs, ThumbContext } from './thumbs/Thumb';
import type { OwnPageText } from './search';
import { goHome, parseHash, stepOf, viewHref, withPrev, withStep, type Route } from './router';
import { bookOf, slotFor } from './book';
import { Home } from './screens/Home';
import { Section } from './screens/Section';
import { Bookmarks } from './screens/Bookmarks';
import { MyFiles } from './screens/MyFiles';
import { Settings } from './screens/Settings';
import { AllTree } from './screens/AllTree';
import { CatalogView, OwnView } from './screens/View';

export interface AppDeps {
  catalog: CatalogStore;
  user: UserStore;
  /** Without it no page thumbnails are made. */
  thumbs?: ThumbStore;
  baseUrl: string;
  /** Without it new app versions are not looked for. */
  appUpdate?: AppUpdate;
  flags: {
    get(key: string): Promise<boolean>;
    set(key: string): Promise<void>;
    clear(key: string): Promise<void>;
  };
  loadOwnText: () => Promise<OwnPageText[]>;
  indexOwnFile: (id: string, onProgress: (done: number, total: number) => void) => Promise<void>;
}

type Loaded = { catalog: CatalogData; pdfs: Record<string, Blob> } | null;

const IOS_FLAG = 'iosHintDismissed';
/** A document that has drawn more pages than this is closed when the viewer is left. */
const KEEP_PDF_RENDERS = 20;

function needsIosHint(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  return ios && !(navigator as unknown as { standalone?: boolean }).standalone;
}

const RESULT_TEXT: Record<string, string> = {
  updated: 'Каталог обновлён',
  'up-to-date': 'У вас последняя версия',
  failed: 'Не удалось проверить обновления',
  offline: 'Нет сети',
};
const NEW_APP = 'Есть новая версия приложения';

function resultText(catalog: string, app: AppUpdateResult): string {
  if (app === 'available') return catalog === 'updated' ? `${RESULT_TEXT.updated}. ${NEW_APP}` : NEW_APP;
  // the app could not be checked: do not say everything is the latest
  if (app === 'offline' && catalog === 'up-to-date') return RESULT_TEXT.failed;
  return RESULT_TEXT[catalog] ?? catalog;
}

export function App({ deps }: { deps: AppDeps }) {
  const { catalog: store, user, baseUrl } = deps;
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  // counts navigations: a link may lead to the URL the viewer was opened with, and it must still reopen
  const [nav, setNav] = useState(0);
  const [data, setData] = useState<Loaded>(null);
  const [ready, setReady] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastCheck, setLastCheck] = useState<string | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [appWaiting, setAppWaiting] = useState(false);
  const [appUpdated, setAppUpdated] = useState(false);

  useEffect(() => {
    const app = deps.appUpdate;
    if (!app) return;
    const update = () => setAppWaiting(app.available());
    const unsubscribe = app.subscribe(update);
    update();
    app.consumeUpdatedFlag().then(setAppUpdated).catch(() => {});
    return unsubscribe;
  }, []);
  const applyUpdate = () => { deps.appUpdate?.apply().catch(() => {}); };

  // one open PDF per document, whoever shows it: opening 30 MB again takes seconds
  const [pdfCache] = useState(() => createPdfCache());
  useEffect(() => () => pdfCache.dispose(), []);
  useEffect(() => { pdfCache.retain(Object.values(data?.pdfs ?? {})); }, [data]);
  // memory is given back in the background and on leaving a long viewing; never between viewer pages
  useEffect(() => watchVisibility(() => {}, pdfCache.releaseAll), []);
  const wasViewing = useRef(false);
  useEffect(() => {
    const viewing = route.name === 'view' || route.name === 'viewOwn' || route.name === 'tile';
    // runs after the viewer is gone, so nothing asks for the document again
    if (wasViewing.current && !viewing) pdfCache.releaseHeavy(KEEP_PDF_RENDERS);
    wasViewing.current = viewing;
  }, [route]);

  const [thumbs, setThumbs] = useState<ThumbService | null>(null);
  useEffect(() => {
    if (!data || !deps.thumbs) return;
    const service = createThumbService({ ...data, store: deps.thumbs, load: pdfCache.get });
    setThumbs(service);
    return () => { setThumbs(null); service.dispose(); };
  }, [data]);
  // in the background the queue must not open again what has just been closed
  useEffect(() => {
    if (!thumbs) return;
    let release: (() => void) | undefined;
    // made while already hidden: no event will tell
    if (document.visibilityState === 'hidden') release = holdThumbs(thumbs);
    return watchVisibility(
      () => { release?.(); release = undefined; },
      () => { release ??= holdThumbs(thumbs); },
    );
  }, [thumbs]);

  const reload = async () => {
    setData(await store.current());
    setLegacy(await store.hasLegacyCatalog());
    setNotice(await store.pendingNotice());
    setLastCheck(await store.lastCheck());
  };

  const check = async (): Promise<string> => {
    setChecking(true);
    // runs alongside: it stays pending while a new version downloads, the catalog must not wait
    const app: Promise<AppUpdateResult> = deps.appUpdate?.check().catch(() => 'none' as const) ?? Promise.resolve('none');
    let r: string;
    try {
      r = await store.checkForUpdate(baseUrl);
      if (r === 'updated') await reload();
      else setLastCheck(await store.lastCheck());
    } finally {
      setChecking(false);
    }
    return resultText(r, await app);
  };

  // the number of the entry on screen, see stepOf
  const step = useRef<number | undefined>(undefined);
  // the address on screen before this one, see prevOf
  const shown = useRef<string | undefined>(undefined);
  const numberEntry = () => {
    let n = stepOf(history.state);
    if (n === undefined) {
      // a new entry; one already numbered was reached by going back or forward, or by reloading
      if (parseHash(location.hash).name === 'home') n = 0;
      else if (step.current !== undefined) n = step.current + 1;
      if (n !== undefined) {
        const state = withStep(history.state, n);
        history.replaceState(n > 0 && shown.current !== undefined ? withPrev(state, shown.current) : state, '');
      }
    }
    step.current = n;
    shown.current = location.hash;
  };

  useEffect(() => {
    numberEntry();
    const onHash = () => { numberEntry(); setRoute(parseHash(location.hash)); setNav(n => n + 1); };
    const onOnline = () => { check().catch(() => {}); };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('online', onOnline);
    (async () => {
      try { await reload(); } catch { /* keep going: still try to download */ } finally { setReady(true); }
      try { navigator.storage?.persist?.()?.catch(() => {}); } catch { /* ignore */ }
      try {
        if (needsIosHint() && !(await deps.flags.get(IOS_FLAG))) setIosHint(true);
      } catch { /* hint is optional */ }
      await check();
    })().catch(() => setChecking(false));
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const cat = data?.catalog ?? null;

  const body = () => {
    if (!ready) return <p class="note screen">Загрузка…</p>;
    if (route.name === 'settings') {
      return (
        <Settings
          catalog={cat} lastCheck={lastCheck} onCheck={check}
          appUpdateAvailable={appWaiting} appUpdated={appUpdated} onApply={applyUpdate}
        />
      );
    }
    if (route.name === 'files') return <MyFiles user={user} indexOwnFile={deps.indexOwnFile} />;
    if (route.name === 'viewOwn') {
      return <OwnView key={route.fileId + ':' + route.pdfPage} fileId={route.fileId} pdfPage={route.pdfPage} user={user} />;
    }
    if (!data || !cat) {
      if (route.name === 'bookmarks') return <Bookmarks catalog={null} user={user} />;
      return (
        <div class="screen">
          <p class="note">
            {checking
              ? 'Загружаем каталог (около 40 МБ)…'
              : legacy
                ? 'Каталог обновляется до новой версии — подключитесь к интернету'
                : 'Каталог ещё не загружен. Подключитесь к интернету — он скачается автоматически.'}
          </p>
          <Home catalog={null} loadOwnText={deps.loadOwnText} />
        </div>
      );
    }
    switch (route.name) {
      case 'tile':
        return (
          <Section
            key={nav}
            catalog={cat} pdfs={data.pdfs} pdfCache={pdfCache} user={user}
            tileId={route.tileId} system={route.system} at={route.at}
          />
        );
      case 'all': return <AllTree catalog={cat} />;
      case 'bookmarks': return <Bookmarks catalog={cat} user={user} />;
      case 'view':
        return (
          <CatalogView
            key={nav}
            catalog={cat} pdfs={data.pdfs} pdfCache={pdfCache} user={user}
            slots={bookOf(cat)} at={slotFor(cat, route.doc, route.pdfPage)}
            href={s => viewHref(s.doc, s.pdfPage)}
            hl={route.hl} via={route.via}
          />
        );
      default: return <Home catalog={cat} loadOwnText={deps.loadOwnText} />;
    }
  };

  const dismissIos = () => { setIosHint(false); deps.flags.set(IOS_FLAG).catch(() => {}); };

  return (
    <div class="app">
      <header class="top">
        {route.name === 'home'
          ? <span class="title">Каталог IVAPER</span>
          : (
            <a
              class="back" href="#/" aria-label="На главный экран"
              onClick={e => { e.preventDefault(); goHome(history, location, step.current); }}
            >
              ‹ Главная
            </a>
          )}
        <a
          class="gear" href="#/settings" aria-label="Настройки"
          // a link to the address on screen would drop the number of the entry
          onClick={route.name === 'settings' ? e => e.preventDefault() : undefined}
        >
          ⚙
        </a>
      </header>
      {/* a reload during the first download would start it over */}
      {appWaiting && route.name === 'home' && !(checking && !data) && (
        <div class="banner" role="status">
          <span>Доступна новая версия приложения</span>
          <button class="action" onClick={applyUpdate}>Обновить</button>
        </div>
      )}
      {notice && (
        <div class="banner" role="status">
          <span>{notice}</span>
          <button aria-label="Закрыть" onClick={() => { setNotice(null); store.ackNotice().catch(() => {}); }}>✕</button>
        </div>
      )}
      {iosHint && (
        <div class="banner" role="status">
          <span>Добавьте на экран Домой, чтобы каталог хранился надёжнее</span>
          <button aria-label="Закрыть" onClick={dismissIos}>✕</button>
        </div>
      )}
      <ThumbContext.Provider value={thumbs}>
        <PreviewProvider pdfs={data?.pdfs} pdfCache={pdfCache} nav={nav}>
          <main class="main">{body()}</main>
        </PreviewProvider>
      </ThumbContext.Provider>
    </div>
  );
}
