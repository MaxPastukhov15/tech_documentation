# One Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the two PDFs as one catalog (2027 plus the 2021 pages 2027 lacks), open a section straight as a ribbon, drop page numbers and document tags from the screens, show Settings as a table.

**Architecture:** A pure module `src/app/book.ts` computes the catalog's ordered list of slots `(doc, pdfPage)` from `CatalogData`. The viewer ribbon is generalized from one PDF to a list of slots over several open PDFs. Screens address pages by `(doc, pdfPage)` as before; data format and parser do not change.

**Tech Stack:** Preact + TypeScript, pdf.js, Vite+ (`vp test`), Playwright.

**Spec:** `docs/superpowers/specs/2027-01-01-one-catalog-design.md`

## Global Constraints

- No Co-Authored-By or other attribution trailers in commits.
- Parser, `CatalogData` and the build output do not change.
- Page labels (`стр. N`, `2.09`, `с. N`) and document badges (`2021`/`2027`) do not appear on catalog screens. Own files keep `стр. N`.
- Article numbers stay visible.
- Memory: at most 4 canvases alive in the ribbon (3 zoomed), as now.
- Commands from `C:\dev\pwa` with a capital `C:`: `npm test`, `npm run typecheck`, `npm run e2e`.

## Review Focus

- A 2021 TOC link pointing at a dropped duplicate page must open the 2027 page of that page's article, not nothing. → Task 1 (`slotFor`) and Task 3 test.
- An old bookmark / recent / address to a dropped 2021 page must open something sensible (the replacement slot), not an error. → Task 3 test.
- A tile whose pages are all 2021 (Ламинация, Испытания) must still open a ribbon. → Task 1 test.
- A catalog update while a section ribbon is open keeps the reader on their page. → Task 3 test.
- Every article is reachable: each `homeOf(article)` slot is in the book. → Task 1 test.

---

### Task 1: The book (`src/app/book.ts`)

**Files:**
- Create: `src/app/book.ts`
- Test: `tests/app/book.test.ts`

**Interfaces:**
- Produces:
  - `export interface Slot { doc: string; pdfPage: number }`
  - `export const BASE_DOC = '2027'`
  - `bookOf(catalog: CatalogData): Slot[]` — all pages of `BASE_DOC` in order, then the other documents' pages in order, minus pages whose articles are all also in `BASE_DOC`. A page with no articles stays. Articles of a page = articles with a location in that doc whose `pdfPage` or `alsoOn` contains the page. Cached per catalog object (WeakMap). If `BASE_DOC` is missing, all pages of all docs in document order.
  - `sectionOf(catalog, tileId: string, system?: string): Slot[]` — book slots whose page has the tile (and the system when given).
  - `systemsOf(catalog, tileId): string[]` — systems of those slots, sorted (`'62'…'82'`, then `'all'`).
  - `indexOf(slots: Slot[], doc: string, pdfPage: number): number` — 0-based index or -1.
  - `slotFor(catalog, doc, pdfPage): Slot` — the slot itself when in the book; else the `BASE_DOC` home of the first article of that page that has one; else the first slot.
  - `homeOf(article: Article): ArticleLocation` — `BASE_DOC` location if any, else `locations[0]`.
  - `pageOf(catalog, slot): PageInfo | undefined`.
  - `titleOf(catalog, slot): string` — `«Створки · IVAPER 70»` (section or tile label, `· IVAPER s` when system is not `all`/null); `«Каталог»` when the page has neither.

- [ ] **Step 1: Write the failing tests** on a small fixture catalog (2027: pages 1–3; 2021: pages 1–5 where p1 has no articles, p2 only shared articles, p3 shared + 2021-only, p4 2021-only, p5 tile `laminaciya` no articles):
  - `bookOf` → `[27:1,27:2,27:3,21:1,21:3,21:4,21:5]`; same array object on a second call.
  - an article listed only in `alsoOn` of a 2021 page counts for that page.
  - `sectionOf(c,'laminaciya')` → `[21:5]`; `sectionOf(c,'ramy','70')` keeps only system 70 pages, 2027 before 2021.
  - `systemsOf` order `['62','70','all']`.
  - `slotFor(c,'2021',2)` → 2027 home of p2's first article; `slotFor(c,'2021',3)` → itself; unknown page → first slot.
  - `homeOf` prefers 2027; for a 2021-only article returns the 2021 location.
  - every article's `homeOf` slot is in `bookOf`.
  - `titleOf` → `'Рамы · IVAPER 70'`, `'Штапик'` for system `all`, `'Каталог'` for a page without section and tiles.
- [ ] **Step 2:** `npm test -- tests/app/book.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/app/book.ts`.
- [ ] **Step 4:** `npm test -- tests/app/book.test.ts` → PASS. Also assert on the real data once by hand: `bookOf` length = 82 + 129 − 64 = 147.
- [ ] **Step 5:** Commit `feat(app): one catalog from both documents`.

### Task 2: Ribbon over slots of several PDFs

**Files:**
- Modify: `src/app/viewer/Viewer.tsx`, `src/app/screens/View.tsx` (OwnView only in this task; CatalogView adapted minimally to compile: one doc's pages as slots)
- Test: `tests/app/ribbon.test.tsx`

**Interfaces:**
- Consumes: `Slot` from Task 1.
- Produces: `ViewerProps` changes:
  - remove `doc`, `pageCount`, `tag`; add `slots: Slot[]`, `docs: Record<string, PDFDocumentProxy>`.
  - `initialPage`, `labelOf(i)`, `linksOf(i)`, `onLink(l, i)`, `onPageChange(i)` all use the 1-based ribbon index `i` (slot `slots[i-1]`).
  - `labelOf` becomes optional; when absent the bar shows only `header`. The bottom `.viewer-nav` row is removed.
  - sizes are measured per index; `PdfPage` gets `doc={docs[slot.doc]}`, `pdfPage={slot.pdfPage}`. A slot whose doc is not (yet) in `docs` keeps its placeholder.

- [ ] **Step 1:** Update `ribbon.test.tsx` helpers to pass `slots` built from a fake doc (`Array.from({length:n},(_, i)=>({doc:'a',pdfPage:i+1}))`, `docs={{a: fake}}`); add test `draws each slot from its own document`: slots `[a:1, b:7, a:2]`, the second slot calls `b.getPage(7)`, never `a.getPage(7)`. Add `no page label row under the ribbon` (`.viewer-nav` absent) and `no document tag` (`.badge` absent in `.viewer-bar`).
- [ ] **Step 2:** `npm test -- tests/app/ribbon.test.tsx` → new tests FAIL.
- [ ] **Step 3:** Change `Viewer.tsx`; `OwnView` passes `slots` of its file (`doc:'own'`), `docs={{own: doc}}`, `labelOf={i => \`стр. ${i}\`}`.
- [ ] **Step 4:** `npm test -- tests/app/ribbon.test.tsx` and `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `refactor(viewer): ribbon of slots from several documents`.

### Task 3: Catalog view on the book; tile opens a ribbon

**Files:**
- Modify: `src/app/screens/View.tsx` (CatalogView), `src/app/router.ts`, `src/app/App.tsx`, `src/app/screens/Section.tsx`
- Test: `tests/app/screens.test.tsx`, `tests/app/router.test.ts`

**Interfaces:**
- Consumes: Task 1 (`bookOf`, `sectionOf`, `systemsOf`, `indexOf`, `slotFor`, `homeOf`, `titleOf`, `pageOf`), Task 2 (`ViewerProps`).
- Produces:
  - `Route` `tile` gains `at?: { doc: string; pdfPage: number }`, parsed from `?at=<doc>:<pdfPage>`; `tileHref(tileId, system?, at?: Slot): string`.
  - `CatalogViewProps` gains `slots: Slot[]` (the ribbon) and `href: (s: Slot) => string` (address of a slot in this ribbon); `doc`/`pdfPage` stay as the opened slot.
  - `Section` renders: no pages → the «нет таких страниц» note; several systems and none chosen → system rows (as now); otherwise `<CatalogView slots={sectionOf(...)} …>` opened at `at` (or the first slot).
  - `#/view/<doc>/<p>` → CatalogView over `bookOf(catalog)` at `slotFor(catalog, doc, p)`.

Behaviour (tests first, replacing the ones named):
- [ ] **Step 1: Write the failing tests** in `screens.test.tsx`:
  - replace `section lists 2021 pages before 2027` and `section row shows document badge` with `a tile with one system opens its pages as one ribbon, 2027 first` (Viewer receives `slots` of the section; no `.row.page` list) and `a tile with several systems lists them, a system opens its ribbon`.
  - `the address of a section ribbon follows the page`: after settling on another slot, `location.hash` = `#/tile/ramy/70?at=2021:3`; reloading that hash opens at that slot.
  - replace `viewer gets the page label, document tag…` with `viewer shows the path only and saves the document in targets`: bar text has no `стр.`/`2.09`, no badge; bookmark title `'Рамы · IVAPER 70'`; target still has `doc` and `printed`.
  - `the whole catalog leaves out duplicate 2021 pages`: `#/view/2027/1` → Viewer `slots` equal `bookOf(catalog)`.
  - `an address of a dropped 2021 page opens its replacement` (`#/view/2021/<dup>` → initial slot = 2027 home).
  - `a TOC link to a dropped page goes to the 2027 page of its article`.
  - `tapping an article in a section ribbon opens the whole catalog at its 2027 page` (`via=link`, `hl`).
  - replace `return label names the other document` with `return button names the section it returns to` (`‹ Вернуться: Рамы · IVAPER 70`).
  - `a catalog update keeps the section ribbon on the page the reader scrolled to`.
  - keep the existing chain / history / path tests green (update expected hashes only).
- [ ] **Step 2:** `npm test -- tests/app/screens.test.tsx tests/app/router.test.ts` → the new tests FAIL.
- [ ] **Step 3:** Implement. CatalogView opens every document in `slots` via `pdfCache.get(pdfs[doc])` (reopen on visibility as now), passes `docs` once all needed are open. Article link → `homeOf`, goto → `slotFor`; both navigate to `viewHref` (whole catalog). `describe(i)` titles via `titleOf` / `«<id> <name>»` for the highlighted article. `useFollowedPage` works on ribbon index with `href(i) = props.href(slots[i-1])`.
- [ ] **Step 4:** `npm test` and `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(app): a section opens as one ribbon of the catalog`.

### Task 4: Search, home, tree, bookmarks without page numbers

**Files:**
- Modify: `src/app/search.ts`, `src/app/screens/Home.tsx`, `src/app/screens/AllTree.tsx`, `src/app/screens/Bookmarks.tsx`; delete `src/app/labels.ts` `pageLabel` if no user is left (keep `LEGACY_DOC`).
- Test: `tests/app/search.test.ts`, `tests/app/screens.test.tsx`, `tests/app/labels.test.ts` (delete with `pageLabel`).

**Interfaces:**
- Consumes: Task 1.
- Produces: `SearchHit` article variant becomes `{ kind: 'article'; article: Article; loc: ArticleLocation; label: string }` with `loc = homeOf(article)` and `label = titleOf(catalog, loc)`; one hit per article.

- [ ] **Step 1: Write the failing tests:**
  - search: replace `article in both documents gives two hits, 2021 first` with `an article in both documents gives one hit on its 2027 page`; `page label…` → `label is the section of the page`; `limit counts rows` unchanged in meaning.
  - screens: `search hit links to its document` → hit for an article in both docs links to `#/view/2027/…?hl=`; row text has no `стр.` and no badge; no `также:` line.
  - `home shows one table of contents row` (`Оглавление`, href `viewHref('2021', tocPdfPage)`), replacing the two toc tests.
  - `shows only tiles that have pages` counts book pages (a tile whose only pages are dropped duplicates is hidden).
  - `tree is one list of systems and their sections` replacing `tree has one top node per document`: nodes `IVAPER 62 › Рамы` etc. link to `tileHref`, followed by shared sections (`Все системы`).
  - `bookmark and recent rows show thumbnail` — no badge.
- [ ] **Step 2:** run those files → FAIL.
- [ ] **Step 3:** Implement. Tree built in `AllTree` from `bookOf`: systems `62,70,74,82` each with their tiles in `TILES` order linking to `tileHref(tile, system)`; then tiles of system `all` linking to `tileHref(tile)`; `catalog.tree` is no longer read.
- [ ] **Step 4:** `npm test`, `npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(app): search, home, tree and bookmarks without page numbers`.

### Task 5: Settings as a table

**Files:**
- Modify: `src/app/screens/Settings.tsx`, `src/app/styles.css`
- Test: `tests/app/screens.test.tsx`

**Interfaces:**
- Consumes: existing Settings props.
- Produces: `<table class="status">` with rows (th / td), exact copy:
  - `Каталог` — `от DD.MM.YYYY` (`catalog.publishedAt`) or `не загружен`
  - `Размер` — `N,N МБ` (sum of `pdfBytes`)
  - `Превью` — `готово D из T`
  - `Последняя проверка` — `DD.MM.YYYY HH:MM` or `ещё не было`
  - `Приложение` — `обновлено` when `appUpdated`, `доступна новая версия` when `appUpdateAvailable`, else `актуально`
  Under the table: `Проверить обновления`, `Обновить` (when available), the result note.

- [ ] **Step 1:** Replace `settings lists both documents`, `settings shows thumbnail progress`, `settings shows app updated once after apply` expectations: cells found by row header; no version hash in the text.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement; table full width, zebra-free, `th` left-aligned muted, `td` right-aligned.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(settings): status as a table`.

### Task 6: Browser tests and the owner's doc

**Files:**
- Modify: `e2e/offline.spec.ts`, `e2e/links.spec.ts` if needed, `docs/how-it-works.md`

- [ ] **Step 1:** Update e2e: `section shows 2021 before 2027` → `a tile opens a ribbon, 2027 first`; `long press in section opens preview` → long press on a search hit; `the path above a page goes back…` → to the section ribbon; offline 2.09/1702 test uses the address and asserts the return button text without page codes; `scrolling down from 2.09 reaches 2.10` asserts the address moves to the next book slot.
- [ ] **Step 2:** `npm run build` then `npm run e2e` → PASS.
- [ ] **Step 3:** Update `docs/how-it-works.md`: sections 7, 7б, 7в (one catalog rule with the 64/35/6/24 counts, ribbon from tiles, no page numbers, settings table).
- [ ] **Step 4:** Commit `test(e2e): one catalog` and `docs: one catalog`.
