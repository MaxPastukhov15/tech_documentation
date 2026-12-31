# Второй документ, превью страниц и переходы по артикулам: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Приложение показывает два документа (обзор 2021 и каталог 2027) в общих плитках, рисует миниатюры страниц на телефоне, делает номера артикулов на страницах нажимаемыми с цепочкой возврата и собирается через Vite+.

**Architecture:** Парсер получает второй разборщик вёрстки «obzor» и сборщик набора документов: один `catalog-<version>.json` на оба PDF, у страниц метка документа и готовые нажимаемые места (`links`). Хранилище на телефоне скачивает только изменившиеся PDF и переключает весь набор атомарно. Миниатюры рисует фоновая очередь из сохранённых PDF в хранилище IndexedDB `thumbs`.

**Tech Stack:** Vite+ (`vite-plus` 1.12: Vite 8.4, Vitest 5.1.2, oxlint, oxfmt), TypeScript, Preact, pdfjs-dist (legacy), idb, vite-plugin-pwa, Playwright, tsx.

**Spec:** `docs/superpowers/specs/2026-12-31-two-documents-preview-links-design.md` (основа: `docs/superpowers/specs/2026-12-11-catalog-viewer-pwa-design.md`)

## Global Constraints

- Минимальные устройства: Android 8+ / Chrome 80+, iOS 15+. `build.target` = `['chrome80', 'safari15']`. pdf.js только из `pdfjs-dist/legacy/build/pdf.mjs`. OffscreenCanvas не использовать (нет в Safari 15).
- Весь интерфейс на русском. Внутри кода страница — `pdfPage` (с 1) плюс `doc` (id документа: `"2021"` или `"2027"`).
- Порядок документов везде (плитки, поиск, «другой документ» при переходе) — порядок в `catalog/documents.json`: сначала `2021`, потом `2027`.
- Подпись страницы: 2027 — `стр. <printed>`; 2021 с кодом — код (`2.09`); 2021 без кода — `с. <pdfPage>`.
- Во вьюере в памяти текущая страница и две соседние; сторона canvas ≤ 4096 px, площадь ≤ 16·10⁶ px. Фоновая очередь миниатюр держит не больше одной страницы одновременно.
- Публикация блокируется (код выхода ≠ 0), если у любого документа: PDF не читается; не найден главный индекс (перечень 2027 / оглавление 2021); > 10% записей индекса без страницы; печатный номер (код) не определён у > 10% страниц (для 2021 — страниц глав 1–6).
- Старый набор удаляется только после того, как все новые PDF скачаны и размеры совпали с манифестом; переключение одной транзакцией.
- Закладки и «Недавние» без поля `doc` означают документ `2027` и открываются как раньше.
- Файлы данных в `public/data/` не коммитятся (как сейчас).

## Review Focus

1. **Номер внутри размера, ГОСТа, RAL или цвета** («1500*1300», «30673-2013», «RAL 9003», «2.0 мм»). Ожидается: не нажимается. Тест: Task 4, `ignores numbers inside sizes, GOST and RAL on both real documents`.
2. **Свайп на другую страницу перед нажатием артикула.** Ожидается: «Вернуться» ведёт на ту страницу, где нажали, а не на открытую изначально. Тест: Task 8, `returns to the page where the link was tapped after swiping`.
3. **Обновился только один PDF, связь оборвалась посреди скачивания.** Ожидается: работает прежний набор целиком, неизменившийся PDF не перекачивается при повторе. Тест: Task 6, `keeps old set when the changed pdf download is truncated`.
4. **Первый запуск: миниатюр ещё нет, рабочий сразу открывает плитку.** Ожидается: серые заглушки с подписью, видимые миниатюры появляются первыми. Тест: Task 9, `visible requests jump the queue`.
5. **Артикул есть только в другом документе.** Ожидается: переход открывает страницу в другом документе, кнопка возврата подписана «(2021)» / «(2027)». Тест: Task 4, `article missing in this document links to the other document`; Task 8, `return label names the other document`.

---

### Task 1: Переход на Vite+

**Files:**
- Modify: `package.json`, `vite.config.ts`, `README.md` (раздел команд)
- Test: существующие `tests/**`

- [ ] **Step 1:** Удалить из devDependencies `vite`, `vitest`; добавить `vite-plus@^1.12.0`. `npm install`.
- [ ] **Step 2:** Скрипты: `"dev": "vp dev"`, `"build": "tsx scripts/build-catalog.ts && vp build"`, `"test": "vp test run --dir tests"`, `"lint": "vp lint"`, `"fmt": "vp fmt"`, `"typecheck": "tsc --noEmit -p ."`. `e2e` не трогать.
- [ ] **Step 3:** В `vite.config.ts` импортировать `defineConfig` из `vite-plus`; плагины Preact и PWA без изменений. Если `import … from 'vitest'` в тестах не разрешается, заменить на `vite-plus/test` во всех тестах.
- [ ] **Step 4:** Run: `npm test` → 81 passed. `npm run typecheck` → без ошибок. `npm run build` → создан `dist/index.html`. `npm run lint` запускается (ошибки линтера допустимы, сборку не блокируют).
- [ ] **Step 5:** README: команды `npm run dev/test/build/lint` (что делает каждая), упоминание Vite+. Commit `build: switch to Vite+`.

### Task 2: Модель данных набора документов и парсер 2027 как документ

**Files:**
- Modify: `src/parser/types.ts`, `src/parser/extract.ts`, `src/parser/sections.ts`, `src/parser/overrides.ts`, `src/parser/buildCatalog.ts`
- Create: `src/parser/ivaperDoc.ts`
- Test: `tests/parser/sections.test.ts`, `tests/parser/buildCatalog.test.ts`, новый `tests/parser/ivaperDoc.test.ts`

**Interfaces:**
- Produces (в `types.ts`; старые `CatalogData`/`Manifest` остаются до Task 5):
  ```ts
  type TileId = /* прежние 12 */ | 'laminaciya' | 'ispytaniya' | 'primery' | 'oboznacheniya';
  interface TextItem { str: string; x: number; y: number; w?: number; h?: number }   // w,h из pdf.js item.width/height
  interface PageInfo { pdfPage: number; printed: string | null; system: SystemId | null; section: string | null; tiles: TileId[] }
  interface PdfLinkAnnot { pdfPage: number; rect: Rect; destPdfPage: number }       // только внутренние GoTo
  type Rect = [number, number, number, number]; // доли страницы 0..1, начало координат слева сверху: [left, top, right, bottom]
  interface DocArticle { id: string; numbers: string[]; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
  interface ParsedDoc { pages: PageInfo[]; articles: DocArticle[]; tocPdfPage?: number; issues: BuildIssue[] }
  ```
- `extractPages(data): Promise<{ pages: PageText[]; links: PdfLinkAnnot[] }>` — ссылки из `page.getAnnotations()` с `subtype === 'Link'` и явным `dest` (страница через `doc.getPageIndex(ref) + 1`).
- `TILES` дополняется в конце: `laminaciya` «Ламинация», `ispytaniya` «Испытания и характеристики», `primery` «Примеры соединений», `oboznacheniya` «Обозначения».
- `parseIvaperDoc(texts: PageText[], o: Overrides): ParsedDoc` в `ivaperDoc.ts` — нынешняя логика `buildCatalog` без версии/файлов; `tiles = tile ? [tile] : []`. `buildCatalog` временно вызывает его (поведение и форма вывода прежние, `tile` у страниц заменён на `tiles`).
- `Overrides.pages[..].tiles?: TileId[]` (прежний `tile` продолжает читаться как `[tile]`); `Overrides.links?: { ignore?: { page: string; article: string; nth?: number }[] }` — только тип, применяется в Task 4.

- [ ] **Step 1: Тесты.** `ivaperDoc.test.ts` › `real catalog as document`: на `catalog/catalog.pdf` `pages.length === 82`, `articles.length === 248`, нет ошибок, страница с `printed === '33'` имеет `tiles` равный `['stvorki']`. `extract.test.ts` › `returns link annotations`: синтетический PDF (pdf-lib) из 2 страниц со ссылкой GoTo со стр. 1 на стр. 2 → `links` = `[{ pdfPage: 1, destPdfPage: 2, rect: [≈…] }]`, прямоугольник в долях с началом слева сверху. Существующие тесты обновить на `tiles`.
- [ ] **Step 2:** Run `npm test` → новые тесты FAIL.
- [ ] **Step 3:** Реализовать интерфейсы выше. Приложение (`Section.tsx`, `Home.tsx`, `tests/app/screens.test.tsx`) перевести с `p.tile === id` на `p.tiles.includes(id)`.
- [ ] **Step 4:** `npm test` и `npm run typecheck` → зелёные.
- [ ] **Step 5:** Commit `refactor(parser): document-level parse, tiles list, link annotations`.

### Task 3: Парсер вёрстки «obzor» (2021)

**Files:**
- Create: `src/parser/obzorDoc.ts`, `catalog/obzor-2021.pdf` (перенести `git mv`-ом не выйдет — файл не в git: переместить из корня и `git add`), `catalog/overrides-2021.json` (`{}`)
- Modify: `src/parser/articles.ts` (вынести общие части разбора строк, если нужно)
- Test: `tests/parser/obzorDoc.test.ts`

**Interfaces:**
- Consumes: `PageText`, `PdfLinkAnnot`, `ParsedDoc`, `Overrides` (Task 2), `articleNumbers`, `scanPageArticles` из `articles.ts`.
- Produces: `parseObzorDoc(texts: PageText[], links: PdfLinkAnnot[], o: Overrides): ParsedDoc` (с `tocPdfPage` = первая страница оглавления).

Правила (из спеки §5.2):
- Код страницы — кандидат `/\b([1-6])\.(\d{2})\b/`, выбирается кандидат, равный ожидаемому (предыдущий код +1 в той же главе или `N.01` следующей главы); если ожидаемого нет — первый кандидат на строке заголовка. Ложные кандидаты вроде «п. 6.11» отбрасываются этим правилом.
- Система по главе: 1→`62`, 2→`70`, 3→`74`, 4→`82`, 5,6→`all`; без кода → `all`.
- Заголовки → плитки по таблице спеки §5.2; два заголовка на странице → обе плитки; без заголовка — наследует раздел предыдущей страницы той же главы. Стр. без кода с «РЕЗУЛЬТАТЫ ИСПЫТАНИЙ» → `ispytaniya`. «ОГЛАВЛЕНИЕ» и страницы-обложки без плиток.
- Оглавление: строки `<артикул> <название> <код> [системы…]`; страница артикула — `destPdfPage` ссылки, чей прямоугольник пересекает строку; иначе страница с этим кодом. Расхождение со сканированием — правило опечаток как в `mergeArticles` (предупреждение).
- Ошибки сборки: оглавление не найдено; > 10% строк без страницы; код не определён у > 10% страниц глав 1–6.

- [ ] **Step 1: Тесты** (`real obzor 2021`, на `catalog/obzor-2021.pdf`, таймаут 180 с): нет ошибок; `pages.length === 129`; `articles.length >= 200`; `tocPdfPage === 7`; страница `printed === '1.02'` (pdf 23) существует и нет страницы с `printed === '6.11'` в главе 1; `1.04` → `system '62'`, `tiles ['ramy']`; `2.09` → `'70'`, `['impost']`; `2.10` → `tiles` содержит `impost` и `shtapik`; pdf 14 → `['laminaciya']`, `printed === null`; `5.08` → `system 'all'`, `['armirovanie']`; `6.01` → `['rolstavni']`; артикул `1702` есть и его страница в главе 2 или общая для 70 (проверить `pages[pdfPage-1].printed` начинается с `2.`); артикулы `1004`, `3152` есть; `1052` отсутствует.
- [ ] **Step 2:** Run `npm test -- obzorDoc` → FAIL.
- [ ] **Step 3:** Реализовать `parseObzorDoc`.
- [ ] **Step 4:** Run → PASS; весь `npm test` зелёный.
- [ ] **Step 5:** Commit `feat(parser): obzor 2021 layout`.

### Task 4: Нажимаемые места на страницах

**Files:**
- Create: `src/parser/pageLinks.ts`
- Test: `tests/parser/pageLinks.test.ts`

**Interfaces:**
- Consumes: `PageText` (с `items` и `w/h`), `PdfLinkAnnot`, `Rect`, `Overrides.links`.
- Produces:
  ```ts
  type PageLink = { kind: 'article'; articleId: string; rect: Rect } | { kind: 'goto'; pdfPage: number; rect: Rect };
  interface LinkTarget { doc: string; pdfPage: number }
  // Где артикул «описан»: основная страница в каждом документе
  type ArticleHomes = Map<string /*номер*/, { articleId: string; homes: LinkTarget[] /* в порядке документов */ }>;
  function findPageLinks(doc: string, page: PageText, annots: PdfLinkAnnot[], homes: ArticleHomes,
                         ignore: { article: string; nth?: number }[]): PageLink[];
  function resolveArticleLink(articleId: string, fromDoc: string, homes: ArticleHomes): LinkTarget | null;
  ```
- Правила: номер — отдельное слово, равное одному из `numbers` известного артикула; не считается, если соседний символ `*`, `-`, `/`, `×`, `,` внутри числа (`1,5`), `.` внутри числа, или предыдущее слово `ГОСТ`/`RAL`/`п.`; списки «1001, 1002» считаются. Не нажимается на собственной основной странице артикула в этом документе. `goto` берутся из аннотаций этой страницы; если `goto` пересекает номер, остаётся только `goto`. Прямоугольник номера — доля ширины item пропорционально позиции символов (`x + w·i/len`), минимальная зона нажатия не здесь (во вьюере). `nth` — порядок вхождения сверху вниз, слева направо, с 1.
- `resolveArticleLink`: основная страница в `fromDoc`, иначе первая в порядке документов.

- [ ] **Step 1: Тесты.** Синтетика: `links article on another page`, `skips article on its own home page`, `goto wins over overlapping number`, `ignore with nth removes only that occurrence`, `article missing in this document links to the other document` (`resolveArticleLink('1052','2021',homes)` → `{doc:'2027',…}`). Реальные PDF: `ignores numbers inside sizes, GOST and RAL on both real documents` — по всем страницам обоих документов ни одна ссылка `article` не попадает в строку, где номер стоит рядом с `*`, `-`, `ГОСТ`, `RAL` (проверка по исходному тексту вокруг прямоугольника); `1702 on 2.09 is a link` в 2021.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(parser): tappable article numbers and pdf links`.

### Task 5: Сборка набора документов

**Files:**
- Create: `catalog/documents.json` (содержимое из спеки §5.1), `src/parser/buildCatalogSet.ts`
- Modify: `src/parser/types.ts` (новые `CatalogData`, `Manifest`), `scripts/build-catalog.ts`; удалить `src/parser/buildCatalog.ts` (тесты перенести)
- Test: `tests/parser/buildCatalogSet.test.ts` (вместо `buildCatalog.test.ts`)

**Interfaces:**
- Produces (`types.ts`, заменяют старые):
  ```ts
  interface DocSource { id: string; title: string; file: string; layout: 'ivaper' | 'obzor' | 'generic'; overrides: string }
  interface ArticleLocation { doc: string; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
  interface Article { id: string; numbers: string[]; locations: ArticleLocation[] }   // locations в порядке документов
  interface DocInfo { id: string; title: string; layout: DocSource['layout']; pdfFile: string; pdfBytes: number; pdfHash: string;
                      pages: PageInfo[]; links: Record<number, PageLink[]>; tocPdfPage?: number }
  interface CatalogData { version: string; publishedAt: string; documents: DocInfo[]; articles: Article[]; tree: TreeNode[] }
  interface Manifest { version: string; publishedAt: string; catalogFile: string; pdfs: { doc: string; file: string; bytes: number; hash: string }[] }
  function buildCatalogSet(inputs: { source: DocSource; pdf: Uint8Array; overrides: Overrides }[], now: Date):
    Promise<{ catalog: CatalogData; issues: BuildIssue[] }>;
  ```
- `pdfHash` = sha256(pdf) первые 12 hex; `pdfFile` = `<id>-<pdfHash>.pdf`; `version` = sha256 от всех pdf, `documents.json` и всех поправок, 12 hex. Ссылки с несуществующей целью отбрасываются с предупреждением. `tree`: узел на документ (`label` = title), внутри как `buildTree`.
- В `pageLinks.ts` добавить `articleHomesOf(articles: Article[], docOrder: string[]): ArticleHomes` (основная страница = `location.pdfPage`); его используют сборка и вьюер (Task 8).
- `scripts/build-catalog.ts` читает `catalog/documents.json`, пишет `catalog-<version>.json`, все pdf и `manifest.json`; вывод `Каталог <version>: <id> <N> стр., …; <M> артикулов`.

- [ ] **Step 1: Тесты** (реальные PDF): `builds both documents without errors` (2 документа в порядке `2021`, `2027`; 129 и 82 страницы); `shared article has two locations` (`3486` → `locations.map(l=>l.doc)` = `['2021','2027']`); `all links point to existing pages`; `version changes when one pdf changes, pdfHash of the other stays`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать; ссылки на страницах считаются после объединения артикулов (нужны `homes` из обоих документов). **Step 4:** PASS; `npx tsx scripts/build-catalog.ts` пишет файлы в `public/data`.
- [ ] **Step 5:** Commit `feat(parser): build catalog set from documents.json`. Приложение не компилируется до конца Task 7 — `typecheck` после этой задачи может падать в `src/app`, это ожидаемо.

### Task 6: Хранилища на телефоне: набор PDF, цели закладок, поиск, адреса

**Files:**
- Modify: `src/app/catalogStore.ts`, `src/app/userStore.ts`, `src/app/search.ts`, `src/app/router.ts`, `src/app/db.ts`
- Create: `src/app/labels.ts`
- Test: `tests/app/catalogStore.test.ts`, `tests/app/userStore.test.ts`, `tests/app/search.test.ts`, новый `tests/app/router.test.ts`

**Interfaces:**
- `CatalogStore.current(): Promise<{ catalog: CatalogData; pdfs: Record<string, Blob> } | null>`. Ключи `blobs`: `catalog:json`, `pdf:<hash>`, `staged:json`, `staged:pdf:<hash>`. Скачиваются только `hash`, которых нет среди `pdf:*`; проверка размера каждого против `bytes`; переключение одной транзакцией: новые staged → `pdf:<hash>`, удаляются `pdf:*` не из нового набора и старый `catalog:pdf`.
- `db.ts`: версия 2, новое хранилище `thumbs` (out-of-line ключи); апгрейд с 1 не трогает данные.
- `Target` каталога: `{ source: 'catalog'; doc?: string; articleId?: string; printed?: string; pdfPage: number }`; `LEGACY_DOC = '2027'`; `targetKey` без `doc` или с `doc === '2027'` даёт прежний ключ, иначе `catalog:<doc>:a:<id>` / `catalog:<doc>:p:<printed>` / `catalog:<doc>:pg:<n>`. `resolveTarget(...)` → `{ ok: true; doc: string; pdfPage: number } | { ok: false; reason: 'missing' }`.
- `SearchHit` статьи: `{ kind: 'article'; article: Article; loc: ArticleLocation; label: string }`; строки одного артикула подряд, по порядку документов; совпадение по названию — по названию любой `location`.
- Роуты: `{ name: 'view'; doc: string; pdfPage: number; hl?: string; via?: 'link' | 'back' }` вместо `viewCatalog`; `#/view/catalog/N` → `doc: '2027'`. `viewHref(doc, pdfPage, opts?: { hl?: string; via?: 'link'|'back' })`.
- `labels.ts`: `pageLabel(doc: DocInfo, pdfPage: number): string` по правилу из Global Constraints.

- [ ] **Step 1: Тесты:** `downloads only changed pdf`, `keeps old set when the changed pdf download is truncated` (второй запуск снова не качает неизменный pdf), `migrates from single-pdf store` (старые `catalog:pdf`/`catalog:json` → после обновления удалены); `legacy bookmark without doc opens 2027`, `targetKey of 2027 target equals legacy key`; `article in both documents gives two hits, 2021 first`; `parses legacy catalog view hash`, `parses via`; `pageLabel` для трёх случаев (`стр. 34`, `2.09`, `с. 14`).
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(app): multi-document stores, targets, search and routes`.

### Task 7: Экраны на два документа

**Files:**
- Modify: `src/app/App.tsx`, `src/app/screens/{Home,Section,AllTree,Bookmarks,Settings,View}.tsx`, `src/app/styles.css`
- Test: `tests/app/screens.test.tsx`

**Interfaces:**
- Consumes: всё из Task 6.
- `CatalogView` props: `{ catalog; pdfs; doc: string; pdfPage; hl?; via?; user }`, ключ компонента `doc:pdfPage:hl`. Шапка: `[IVAPER N] › раздел › pageLabel` плюс метка документа.
- Home: плитки `TILES` в их порядке, где есть страницы хотя бы одного документа; строка «Оглавление 2021» для каждого документа с `tocPdfPage` (текст `Оглавление <id>`), ведёт на `viewHref(doc, tocPdfPage)`.
- Section: страницы всех документов с `tiles.includes(tileId)`, системы — объединение; порядок: документы по порядку, внутри по `pdfPage`. Строка: (место под миниатюру — Task 10) `pageLabel` — раздел — метка `[2021]`.
- Текст первой загрузки в `App.tsx`: `Загружаем каталог (около 40 МБ)…` — размер считать из суммы `bytes` манифеста недоступно до загрузки, поэтому фиксированный текст.
- Settings: по строке на документ: title, дата публикации набора, размер PDF в МБ.

- [ ] **Step 1: Тесты:** `section lists 2021 pages before 2027`, `section row shows document badge`, `home shows toc link for 2021`, `search hit links to its document`, `settings lists both documents`, прежние тесты экранов на новом фикстурном `CatalogData`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** `npm test`, `npm run typecheck` → зелёные (с этой задачи typecheck снова обязателен).
- [ ] **Step 5:** Commit `feat(app): screens for two documents`.

### Task 8: Нажимаемые места во вьюере и цепочка возврата

**Files:**
- Create: `src/app/viewer/returnStack.ts`, `src/app/viewer/LinkLayer.tsx`
- Modify: `src/app/viewer/Viewer.tsx`, `src/app/viewer/PdfPage.tsx`, `src/app/viewer/viewer.css`, `src/app/screens/View.tsx`
- Test: `tests/app/returnStack.test.ts`, `tests/app/screens.test.tsx`

**Interfaces:**
- Интерфейс:
  ```ts
  interface Place { doc: string; pdfPage: number }
  interface ReturnStack { push(p: Place): void; pop(): Place | null; peek(): Place | null; clear(): void;
                          onEnter(p: Place, via?: 'link' | 'back'): void }   // хранение в sessionStorage, ключ 'returnStack'
  function createReturnStack(storage: Pick<Storage, 'getItem' | 'setItem'>): ReturnStack;
  ```
  `onEnter`: `via` задан → ничего; иначе если `peek()` равен `p` → `pop()` (системная «Назад»), иначе `clear()`.
- Нажатие ссылки во `CatalogView`: (1) `location.replace(viewHref(doc, cur))` — текущий URL на страницу, которая сейчас видна; (2) `push({doc, pdfPage: cur})`; (3) `location.hash = viewHref(target.doc, target.pdfPage, { hl: articleId, via: 'link' })` (для `goto` — без `hl`). Цель `article` — `resolveArticleLink(articleId, doc, articleHomesOf(catalog.articles, catalog.documents.map(d => d.id)))` (Task 4/5, импорт из `src/parser/pageLinks`).
- Кнопка внизу вьюера, если `peek()` не пуст: `‹ Вернуться к <pageLabel>`, для другого документа ` (<doc>)`; нажатие: `pop()` и `location.replace(viewHref(place.doc, place.pdfPage, { via: 'back' }))`.
- `Viewer` получает `linksOf?: (pdfPage) => PageLink[]`, `onLink?: (l: PageLink) => void`, `footer?: ComponentChildren`. `LinkLayer` рисует абсолютные элементы по `Rect` (в процентах от страницы), зона нажатия не меньше 32×32 css px, пунктирное подчёркивание; нажатия игнорируются, пока идёт жест (pinch/pan) или `zoom` меняется.

- [ ] **Step 1: Тесты:** `returnStack`: `push/pop order`, `onEnter without via clears unless returning to top`, `persists in storage`. Экран (Viewer замокан, но `LinkLayer` тестируется отдельно в jsdom): `tapping article link pushes current page and navigates with via=link`, `returns to the page where the link was tapped after swiping` (сменить страницу через `onPageChange`, затем ссылку → в стеке новая страница), `return label names the other document`, `opening from search starts a new chain`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS, typecheck зелёный.
- [ ] **Step 5:** Commit `feat(viewer): tappable articles and return chain`.

### Task 9: Миниатюры: хранилище, отрисовка, фоновая очередь

**Files:**
- Create: `src/app/thumbs/thumbStore.ts`, `src/app/thumbs/renderThumb.ts`, `src/app/thumbs/thumbQueue.ts`, `src/app/thumbs/thumbService.ts`
- Test: `tests/app/thumbQueue.test.ts`, `tests/app/thumbStore.test.ts`

**Interfaces:**
- `thumbKey(doc: string, pdfHash: string, pdfPage: number): string` → `<doc>:<pdfHash>:<pdfPage>`.
- `ThumbStore { get(key): Promise<Blob | undefined>; put(key, blob): Promise<void>; keepOnly(prefixes: string[]): Promise<void>; count(prefixes: string[]): Promise<number> }` поверх хранилища `thumbs`.
- `renderThumb(doc: PDFDocumentProxy, pdfPage: number, cssWidth = 160): Promise<Blob>` — ширина в пикселях `min(320, cssWidth·dpr)`, обычный canvas, `toBlob('image/jpeg', 0.7)`, после — `canvas.width = 0`, `page.cleanup()`.
- Интерфейс:
  ```ts
  interface ThumbQueue { want(key: string, visible: boolean): void; pause(): void; resume(): void; onReady(cb: (key: string) => void): () => void }
  function createThumbQueue(opts: { store: ThumbStore; render: (key: string) => Promise<Blob>;
    idle: (cb: () => void) => void; gapMs: number }): ThumbQueue;
  ```
  Одна задача одновременно; `visible` — в начало очереди; `pause` останавливает после текущей; уже сохранённые пропускаются.
- `ThumbService { url(doc, pdfPage): string | null; want(doc, pdfPage, visible): void; progress(): { done: number; total: number }; pause(); resume(); subscribe(cb): () => void }` — создаётся в `App` после `current()`: ставит в очередь все страницы всех документов, вызывает `keepOnly` по текущим `doc:pdfHash:`, держит object URL. `idle` = `requestIdleCallback` или `setTimeout(cb, 200)`; `gapMs` = 150.

- [ ] **Step 1: Тесты** (fake-indexeddb, фейковые `render`/`idle`): `renders each page once`, `visible requests jump the queue`, `pause stops after current job`, `skips already stored`, `keepOnly drops thumbs of replaced pdf`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(app): background page thumbnails`.

### Task 10: Миниатюры в списках и крупное превью

**Files:**
- Create: `src/app/thumbs/Thumb.tsx`, `src/app/preview/useLongPress.ts`, `src/app/preview/PreviewOverlay.tsx`
- Modify: `src/app/App.tsx`, `src/app/screens/{Home,Section,Bookmarks,Settings,View}.tsx`, `src/app/styles.css`
- Test: `tests/app/screens.test.tsx`, `tests/app/longPress.test.ts`

**Interfaces:**
- Consumes: `ThumbService` (Task 9) — передаётся через `AppDeps`/контекст `ThumbContext`.
- `<Thumb doc pdfPage label />`: `img` из `url()` или серая заглушка с `label`; при появлении в области видимости (`IntersectionObserver`, если нет — сразу) вызывает `want(…, true)`.
- `useLongPress(onLong: () => void, ms = 500)`: обработчики pointer; движение > 10 px отменяет; после долгого нажатия клик по ссылке подавляется.
- `PreviewOverlay { doc: PDFDocumentProxy; pdfPage; href; onClose }`: страница во весь экран через `PdfPage` без текстового слоя (добавить проп `textLayer?: boolean`, по умолчанию `true`), нажатие → `location.hash = href`, мимо/«Назад» → `onClose`.
- Миниатюры в: результатах поиска (статьи), строках раздела, закладках и «Недавних» (для целей каталога). `CatalogView` вызывает `thumbs.pause()` при монтировании и `resume()` при размонтировании; списки ставят паузу на 500 мс после `scroll`.
- Settings: строка `Превью: готово <done> из <total>`.

- [ ] **Step 1: Тесты:** `section row shows placeholder then image`, `long press opens preview, tap opens page`, `short tap navigates normally`, `move cancels long press`, `settings shows thumbnail progress`, `viewer pauses thumbnail queue`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS, typecheck зелёный.
- [ ] **Step 5:** Commit `feat(app): thumbnails in lists and long-press preview`.

### Task 11: Офлайн-проверка в браузере и документация

**Files:**
- Modify: `e2e/offline.spec.ts`, `docs/how-it-works.md`, `README.md`, `vite.config.ts` (название приложения «Каталог IVAPER»)
- Test: `e2e/offline.spec.ts`

- [ ] **Step 1: e2e тесты:** `offline: open 2.09, tap 1702, return by button and by system back` (после загрузки и перехода в offline); `long press in section opens preview`; `section shows 2021 before 2027`. Существующие e2e обновить на новые адреса.
- [ ] **Step 2:** Run `npm run build && npm run e2e` → новые FAIL до правок/зелёные после.
- [ ] **Step 3:** `how-it-works.md`: два документа и `documents.json`, вёрстка «obzor» (коды, главы, оглавление), новые плитки, нажимаемые номера и `links.ignore` с примером, цепочка возврата, миниатюры и прогресс в настройках, команды `vp`. README: где лежит второй PDF, как его заменить, команды. Проверить вручную на эмуляторе Android 8 (2 ГБ): фоновая отрисовка 211 миниатюр без вылета, прокрутка без рывков — результат записать в описание PR.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` → всё зелёное.
- [ ] **Step 5:** Commit `test(e2e): offline links and previews; docs`.
