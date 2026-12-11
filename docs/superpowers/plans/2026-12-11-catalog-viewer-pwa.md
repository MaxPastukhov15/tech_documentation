# Офлайн-просмотрщик каталога (PWA): план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PWA для телефонов и планшетов, которая без интернета показывает PDF-каталог IVAPER с поиском по артикулу и разделами. Каталог обновляется загрузкой нового PDF в GitHub.

**Architecture:** Чистый TypeScript-парсер (`src/parser/`) в GitHub Actions превращает `catalog/catalog.pdf` в `catalog.json` (страницы, разделы, артикулы) и публикует всё на GitHub Pages. Клиент на Preact хранит PDF и индекс в IndexedDB, обновляется поэтапно (новая версия рядом со старой), рендерит страницы через legacy-сборку pdf.js. Service worker (vite-plugin-pwa) кеширует оболочку.

**Tech Stack:** Vite, TypeScript, Preact, pdfjs-dist (legacy build), vite-plugin-pwa (Workbox), idb, Vitest + fake-indexeddb, Playwright, tsx, GitHub Actions + Pages.

**Spec:** `docs/superpowers/specs/2026-12-11-catalog-viewer-pwa-design.md`

## Global Constraints

- Минимальные устройства: Android 8+ / Chrome 80+, iOS 15+. `build.target` = `['chrome80', 'safari15']`. pdf.js импортируется только из `pdfjs-dist/legacy/build/pdf.mjs`.
- Входа и учётных записей нет.
- Весь интерфейс на русском языке. На экране показывается **печатный** номер страницы, внутри кода везде используется номер страницы PDF (`pdfPage`, с 1).
- Во вьюере в памяти держатся только текущая страница и две соседние; сторона canvas ≤ 4096 px, площадь ≤ 16·10⁶ px.
- Официальный каталог один, лежит в `catalog/catalog.pdf`; поправки в `catalog/overrides.json`.
- Перечень артикулов — главный источник: при расхождении с текстом страницы номер страницы и название берутся из него.
- Публикация блокируется (код выхода ≠ 0, Pages не деплоится), если: PDF не читается; перечень не найден (кроме `"layout": "generic"`); > 10% артикулов перечня не сопоставлены со страницей; печатный номер не определён у > 10% страниц.
- Старая версия каталога удаляется только после того, как новая полностью скачана и проверена (размер в байтах совпадает с `manifest.pdfBytes`).
- Плашка «Каталог обновлён до версии от ДД.ММ.ГГГГ» показывается один раз на версию.
- «Недавние» — максимум 20 записей.

## Review Focus

1. **Обрыв связи посреди скачивания обновления.** Ожидается: старая версия продолжает работать, при следующем выходе в сеть загрузка начинается заново. Тест: Task 7, `keeps old version when download is truncated`.
2. **Первый запуск без сети (каталог ещё не скачан или стёрт iOS).** Ожидается: понятный экран «Подключитесь к интернету, чтобы загрузить каталог», а не пустота. Тест: Task 10, `shows offline-empty message`.
3. **Запрос с пробелами, точками или в другой раскладке** (« 3486 », «3486.», «штапик»/«ШТАПИК»). Ожидается: результат тот же, что для «3486» или «Штапик». Тест: Task 6, `normalizes query`.
4. **Закладка на артикул, который исчез в новой версии.** Ожидается: закладка помечена «не найден в текущей версии» и не открывает случайную страницу. Тест: Task 8, `marks bookmark missing`.
5. **Свой PDF без текста (скан) или повреждённый файл.** Ожидается: файл добавляется и открывается для просмотра (если читается), поиск по нему пишет «в файле нет текста»; повреждённый файл отклоняется с сообщением, приложение не падает. Тест: Task 8, `rejects corrupt pdf`, и Task 10, `own scan shows no-text note`.

---

## Файловая структура

```
catalog/catalog.pdf            официальный PDF (перенести из корня)
catalog/overrides.json         ручные поправки
scripts/build-catalog.ts       CLI: PDF → public-data/ (catalog.json, pdf, manifest.json)
src/parser/types.ts            общие типы (парсер и клиент)
src/parser/extract.ts          PDF → строки текста по страницам (pdf.js)
src/parser/pageNumbers.ts      печатные номера страниц
src/parser/sections.ts         система/раздел/плитка для страниц, дерево
src/parser/articles.ts         перечень + сканирование страниц + слияние
src/parser/overrides.ts        применение поправок
src/parser/buildCatalog.ts     сборка CatalogData + проверки
src/app/search.ts              нормализация и поиск
src/app/db.ts                  открытие IndexedDB (stores)
src/app/catalogStore.ts        официальный каталог: версии, поэтапное обновление
src/app/userStore.ts           закладки, недавние, свои файлы
src/app/ownIndex.ts            индекс своих PDF на устройстве
src/app/pdf.ts                 загрузка pdf.js legacy + worker
src/app/viewer/PdfPage.tsx     рендер одной страницы + подсветка
src/app/viewer/Viewer.tsx      листание, зум, окно из 3 страниц
src/app/screens/*.tsx          Home, Section, Bookmarks, MyFiles, Settings
src/app/App.tsx, main.tsx      роутинг (hash), баннеры
tests/…                        Vitest; e2e/ — Playwright
.github/workflows/deploy.yml   сборка индекса + Pages
```

---

### Task 1: Каркас проекта и извлечение текста из PDF

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore` (`node_modules`, `dist`, `public-data`), `src/parser/types.ts`, `src/parser/extract.ts`, `tests/parser/extract.test.ts`
- Move: `К ежедневнику  2027.pdf` → `catalog/catalog.pdf`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type SystemId = '62' | '70' | '74' | '82' | 'all';
  export type TileId = 'shtapik'|'uplotneniya'|'armirovanie'|'rasshiriteli'|'ramy'|'stvorki'|'impost'|'komplektuyushchie'|'soediniteli'|'multi'|'rolstavni'|'arhiv';
  export interface PageText { pdfPage: number; lines: string[] }
  export interface PageInfo { pdfPage: number; printed: string | null; system: SystemId | null; section: string | null; tile: TileId | null }
  export interface Article { id: string; numbers: string[]; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
  export interface TreeNode { label: string; pdfPage: number; children: TreeNode[] }
  export interface CatalogData { version: string; publishedAt: string; pdfFile: string; layout: 'ivaper' | 'generic'; pages: PageInfo[]; articles: Article[]; tree: TreeNode[] }
  export interface Manifest { version: string; publishedAt: string; catalogFile: string; pdfFile: string; pdfBytes: number }
  export interface BuildIssue { level: 'warning' | 'error'; message: string }
  ```
- Produces: `extractPages(data: Uint8Array): Promise<PageText[]>` (`extract.ts`, работает и в Node, и в браузере).

- [ ] **Step 1:** Инициализировать проект: `npm init -y`, установить `preact vite @preact/preset-vite typescript pdfjs-dist idb vite-plugin-pwa` и dev-зависимости `vitest fake-indexeddb @playwright/test tsx @types/node`. Скрипты: `dev`, `build` (`tsx scripts/build-catalog.ts && vite build`), `test` (`vitest run`), `e2e` (`playwright test`). `vite.config.ts`: `base: './'`, `build.target: ['chrome80','safari15']`, `publicDir: 'public-data'`.
- [ ] **Step 2: Failing test** `tests/parser/extract.test.ts`:
  ```ts
  const pages = await extractPages(readFileSync('catalog/catalog.pdf'));
  expect(pages).toHaveLength(82);
  expect(pages[0].lines).toEqual([]);                         // обложка — картинка
  expect(pages[24].lines).toContain('Профильная система IVAPER 70');
  expect(pages[24].lines.some(l => l.startsWith('1052 Створка дверная'))).toBe(true);
  expect(pages[78].lines[0]).toBe('ПЕРЕЧЕНЬ АРТИКУЛОВ');
  ```
- [ ] **Step 3:** Запустить `npx vitest run tests/parser/extract.test.ts`. Ожидается FAIL (нет модуля).
- [ ] **Step 4:** Реализовать `extractPages`: `getDocument({ data, disableFontFace: true })` из legacy-сборки → `getTextContent()` → группировка items в строки по `transform[5]` (допуск 2pt), внутри строки сортировка по x, склейка через пробел, `trim`, пустые строки отбрасываются, порядок строк сверху вниз.
- [ ] **Step 5:** Запустить тест. Ожидается PASS. Если точная строка заголовка отличается (например, из-за двойных пробелов), нормализовать пробелы в `extractPages`, а не править ожидания теста.
- [ ] **Step 6: Commit** `feat: project scaffold and PDF text extraction`.

### Task 2: Печатные номера страниц

**Files:** Create `src/parser/pageNumbers.ts`, `tests/parser/pageNumbers.test.ts`

**Interfaces:**
- Consumes: `PageText`.
- Produces: `detectPrintedNumbers(pages: PageText[]): { printed: (string | null)[]; offset: number | null; undetected: number }`. Индекс массива = `pdfPage - 1`.

Алгоритм (не следует однозначно из сигнатуры): кандидаты — строки, целиком состоящие из 2–3 цифр, а также 4-значные, начинающиеся на «20» (на чётных страницах печатный номер в тексте слипается с «20»: «2018» = стр. 18; кандидатами считаются и «2018», и «18»). Для каждого кандидата считается `n - pdfPage`. `offset` — самая частая разница, если её поддерживает ≥ 50% страниц с текстом. Тогда `printed[i] = String(pdfPage + offset)` для страниц, у которых номер есть среди кандидатов; для страниц без текста (картинки) и без кандидатов печатный номер всё равно вычисляется через offset, но `undetected` считает только страницы **с текстом** и без подтверждения. Если offset не найден, все `null`.

- [ ] **Step 1: Failing test** на реальном PDF: `offset === 8`; `printed[24] === '33'`; `printed[9] === '18'`; `printed[78] === '87'`; `printed[0] === null` (правило: страницы до первой страницы с подтверждённым номером получают `null`); `undetected / 74 <= 0.1`. Синтетический тест: страницы без цифр → `offset === null`.
- [ ] **Step 2:** Запустить, FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Запустить, PASS.
- [ ] **Step 5: Commit** `feat: printed page number detection`.

### Task 3: Системы, разделы, плитки, дерево

**Files:** Create `src/parser/sections.ts`, `tests/parser/sections.test.ts`

**Interfaces:**
- Consumes: `PageText`, `printed` из Task 2.
- Produces: `assignSections(pages: PageText[], printed: (string|null)[]): PageInfo[]`, `buildTree(pages: PageInfo[]): TreeNode[]`, `TILES: { id: TileId; label: string }[]` (порядок плиток на главном экране).

Правила:
- Система: `/Профильн\S* систем\S* IVAPER (62|70|74|82)(?!\s*I)/` → id; строка содержит `62I70I74I82` → `'all'`; страница с разделом, у которого нет фразы «Профильная система» (Штапик, Уплотнения, Армирования, Соединители, Расширители, Мультисистемные, Архив, Рольставни, Условные обозначения, Перечень артикулов) → `'all'`.
- Раздел: первая строка страницы, совпадающая (без учёта регистра) с одним из известных названий: ОСНОВНАЯ КОМБИНАЦИЯ, РАМЫ, СТВОРКИ, ИМПОСТ, КОМПЛЕКТУЮЩИЕ, ШТАПИК, УПЛОТНЕНИЯ, АРМИРОВАНИЯ, СОЕДИНИТЕЛИ, РАСШИРИТЕЛИ, «Мультисистемные профили и комплектующие», АРХИВ, Рольставни, УСЛОВНЫЕ ОБОЗНАЧЕНИЯ, ПЕРЕЧЕНЬ АРТИКУЛОВ. Если раздела нет, страница наследует раздел и систему предыдущей страницы с текстом. Страницы до первой распознанной: `section = null`.
- Плитки (`TILES`, в этом порядке): Штапик, Уплотнения, Армирование, Расширители, Рамы, Створки, Импост, Комплектующие, Соединители, Мультисистемные, Рольставни, Архив. ОСНОВНАЯ КОМБИНАЦИЯ / УСЛОВНЫЕ ОБОЗНАЧЕНИЯ / ПЕРЕЧЕНЬ → `tile = null` (видны только в дереве «Весь каталог»). «Соединители» добавлены к списку плиток из спецификации, потому что такой раздел есть в PDF (стр. 53–58).
- Дерево: верхний уровень — «IVAPER 62/70/74/82» (в порядке появления), затем узлы сквозных разделов; второй уровень — разделы системы. `pdfPage` узла — первая страница раздела.

- [ ] **Step 1: Failing test** (реальный PDF, pdfPage → ожидание): 10 → `{system:'62', tile:'ramy'}`; 17 → `{'62','komplektuyushchie'}`; 25 → `{'70','stvorki'}`; 33 → `{'74','ramy'}`; 39 → `{'82','ramy'}`; 44 → `{'all','shtapik'}`; 47 → `{'all','armirovanie'}`; 53 → `{'all','soediniteli'}`; 60 → `{'all','rasshiriteli'}`; 64 → `{'all','multi'}`; 72 → `{'all','arhiv'}`; 73 → `{'all','rolstavni'}`; 1 → `section === null`. Дерево: первый узел `label === 'IVAPER 62'`, его дочерний узел «Рамы» с `pdfPage === 10`.
- [ ] **Step 2:** Запустить, FAIL.
- [ ] **Step 3:** Реализовать. Если какое-то ожидание не сходится с реальным текстом, сначала посмотреть `extractPages` для этой страницы и уточнить правило, а не ожидание. Ожидания взяты из колонтитулов PDF.
- [ ] **Step 4:** Запустить, PASS.
- [ ] **Step 5: Commit** `feat: section and system detection`.

### Task 4: Артикулы

**Files:** Create `src/parser/articles.ts`, `tests/parser/articles.test.ts`

**Interfaces:**
- Consumes: `PageText`, `PageInfo`, `printed`.
- Produces:
  - `parseArticleIndex(pages: PageText[]): { id: string; name: string; printedPage: string }[] | null` (`null`, если нет страницы с «ПЕРЕЧЕНЬ АРТИКУЛОВ»).
  - `scanPageArticles(page: PageText): { id: string; name: string }[]`
  - `mergeArticles(index, scanned: Map<number, {id,name}[]>, pages: PageInfo[]): { articles: Article[]; issues: BuildIssue[] }`
  - `articleNumbers(id: string): string[]` — «3510 + 3511» → `['3510','3511']`, «3005 EURO» → `['3005']`, «ELITE XT …» → `[]`.

Правила:
- Перечень: страницы, начиная с той, где есть «ПЕРЕЧЕНЬ АРТИКУЛОВ», и до конца. Запись — строка, начинающаяся с ID (`\d{3,}(\s*\+\s*\d{3,})?(\s+[A-ZА-Я]{2,}\b)?` или `\d{2}\*+`), за которой идёт название, а в конце номер страницы `\s(\d{1,3})$`. Строка без ID в начале — продолжение названия предыдущей записи; если номер страницы есть только в продолжении, он берётся оттуда. Строки колонтитула (одиночные числа, «20NN») пропускаются.
- Сканирование страницы: строки, начинающиеся с того же шаблона ID, за которым идёт буквенное название (не «мм»/«м»/«шт.» сразу после числа).
- Слияние: `pdfPage` = страница, чей печатный номер равен `printedPage` из перечня; название берётся из перечня. `alsoOn` — другие страницы, где ID найден сканированием, по возрастанию. ID, которые есть только в сканировании, добавляются со своей первой страницей и `alsoOn` из остальных. Предупреждения: печатный номер из перечня не найден (`error`-кандидат, учитывается в 10%-пороге Task 5); на странице из перечня ID при сканировании не найден (warning).
- `system` у артикула = `system` его основной страницы.

- [ ] **Step 1: Failing test**:
  ```ts
  const idx = parseArticleIndex(pages)!;
  expect(idx.find(a => a.id === '1001')).toEqual({ id: '1001', name: 'Рама оконная и дверная 66 мм', printedPage: '31' });
  expect(idx.find(a => a.id === '1151')!.name).toBe('Уплотнение для стекла 4.5 - 5.5 мм');
  const { articles } = mergeArticles(idx, scanned, infos);
  const a1052 = articles.find(a => a.id === '1052')!;
  expect(a1052.pdfPage).toBe(25); expect(a1052.name).toBe('Створка дверная 103 мм'); // перечень важнее страницы
  expect(articles.find(a => a.id === '1700')!.alsoOn.length).toBeGreaterThanOrEqual(2);
  expect(articles.filter(a => a.id.startsWith('3005')).map(a => a.id).sort()).toEqual(['3005', '3005 EURO']);
  expect(articleNumbers('3510 + 3511')).toEqual(['3510', '3511']);
  ```
  Плюс синтетический тест: `parseArticleIndex([{pdfPage:1, lines:['Просто текст']}]) === null`.
- [ ] **Step 2:** Запустить, FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Запустить, PASS. Вывести в консоль теста число артикулов и число предупреждений: это ориентир для порога в Task 5 (ожидается ~240 артикулов, несопоставленных < 10%).
- [ ] **Step 5: Commit** `feat: article index parsing and merge`.

### Task 5: Сборка каталога, поправки, CLI

**Files:** Create `src/parser/overrides.ts`, `src/parser/buildCatalog.ts`, `scripts/build-catalog.ts`, `catalog/overrides.json`, `tests/parser/buildCatalog.test.ts`

**Interfaces:**
- Consumes: всё из Tasks 1–4.
- Produces:
  - `interface Overrides { layout?: 'ivaper'|'generic'; pages?: Record<string /*printed*/, { section?: string; tile?: TileId | null; system?: SystemId }>; articles?: { add?: {id:string;name:string;printedPage:string}[]; rename?: Record<string,string>; hide?: string[] }; sectionLabels?: Record<string,string> }`
  - `applyOverrides(pages: PageInfo[], articles: Article[], o: Overrides): { pages; articles; issues: BuildIssue[] }`
  - `buildCatalog(pdf: Uint8Array, o: Overrides, now: Date): Promise<{ catalog: CatalogData; issues: BuildIssue[] }>`; `catalog.version` = первые 12 символов sha256 от PDF + JSON поправок; `publishedAt` = ISO-строка от `now`; `pdfFile` = `catalog-<version>.pdf`.
  - CLI `tsx scripts/build-catalog.ts [--out public-data]`: пишет `public-data/data/catalog-<v>.json`, `public-data/data/catalog-<v>.pdf`, `public-data/data/manifest.json` (`Manifest`); печатает предупреждения; дописывает их Markdown-списком в `$GITHUB_STEP_SUMMARY`, если переменная задана; при любой проблеме уровня `error` завершается с кодом 1.
- Пороги ошибок — из Global Constraints. Для `layout: 'generic'` отсутствие перечня не является ошибкой: тогда `articles` = только результат сканирования, плитки пустые.

- [ ] **Step 1: Failing tests**:
  - реальный PDF + `{}` → нет `error`, `catalog.pages.length === 82`, `catalog.version` состоит из 12 hex-символов;
  - синтетический PDF без перечня + `{}` → есть `error`, в сообщении есть «Перечень артикулов не найден»; с `{layout:'generic'}` → ошибок нет;
  - поправка `{pages:{'55':{tile:'shtapik'}}}` → у страницы с печатным номером 55 `tile === 'shtapik'`; `{articles:{hide:['1001']}}` → 1001 отсутствует;
  - синтетический PDF создаётся в тесте через `pdf-lib` (dev-зависимость, поддерживает кириллицу через встроенный шрифт `@pdf-lib/fontkit` + `tests/fixtures/PTSans-Regular.ttf`).
- [ ] **Step 2:** Запустить, FAIL.
- [ ] **Step 3:** Реализовать модули и CLI. `catalog/overrides.json` = `{}`.
- [ ] **Step 4:** Запустить тесты, PASS. Затем `npx tsx scripts/build-catalog.ts`: ожидается код выхода 0, в `public-data/data/` три файла, размер `manifest.json.pdfBytes` равен размеру PDF.
- [ ] **Step 5: Commit** `feat: catalog build with overrides and publish gates`.

### Task 6: Поиск

**Files:** Create `src/app/search.ts`, `tests/app/search.test.ts`

**Interfaces:**
- Consumes: `Article`, `CatalogData`.
- Produces:
  - `normalize(q: string): string` — trim, нижний регистр, `ё→е`, пунктуация (кроме `+` и `*`) заменяется пробелом, повторные пробелы схлопываются.
  - `interface OwnPageText { fileId: string; fileName: string; pdfPage: number; text: string }`
  - `type SearchHit = { kind: 'article'; article: Article; printed: string | null } | { kind: 'own'; fileId: string; fileName: string; pdfPage: number; snippet: string }`
  - `search(q: string, catalog: CatalogData | null, own: OwnPageText[], limit = 50): { catalog: SearchHit[]; own: SearchHit[] }`

Ранжирование каталога: точное совпадение номера → номер начинается с запроса → все слова запроса входят в название (по префиксу слова). При равенстве — по номеру. Пустой запрос → пустые списки. Сниппет своего файла — ±40 символов вокруг совпадения.

- [ ] **Step 1: Failing tests** (на маленьком фикстурном каталоге из 5 артикулов, включая «3486», «3005», «3005 EURO», «3510 + 3511», «1124 Штапик 28.0 мм»):
  - `search('348', …)` → первый результат 3486;
  - `search('3005', …)` → оба 3005 и 3005 EURO, первым идёт 3005;
  - `search('3511', …)` → «3510 + 3511»;
  - **`normalizes query`**: `' 3486. '` и `'3486'` дают одинаковый результат; `'ШТАПИК'` и `'штапик'` находят 1124;
  - own: текст «давление 5 бар» находится по `'давлен'`, в сниппете есть «давление».
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: search`.

### Task 7: Хранилище официального каталога и поэтапное обновление

**Files:** Create `src/app/db.ts`, `src/app/catalogStore.ts`, `tests/app/catalogStore.test.ts`

**Interfaces:**
- Produces:
  - `openDb(): Promise<IDBPDatabase>` со stores: `kv` (ключ-значение), `blobs` (key → Blob), `bookmarks`, `recents`, `ownFiles`, `ownText`.
  - `interface CatalogStore { current(): Promise<{ catalog: CatalogData; pdf: Blob } | null>; checkForUpdate(baseUrl: string, fetchFn?: typeof fetch): Promise<'updated' | 'up-to-date' | 'failed' | 'offline'>; pendingNotice(): Promise<string | null>; ackNotice(): Promise<void>; lastCheck(): Promise<string | null> }`
  - `createCatalogStore(db): CatalogStore`

Поведение `checkForUpdate`: загрузить `data/manifest.json` (`cache: 'no-store'`). Если версия совпадает с активной → `'up-to-date'`. Иначе скачать `catalogFile` и `pdfFile` в `blobs` под ключами `staged:*`; проверить `pdf.size === manifest.pdfBytes` и что JSON разбирается. Только потом одной транзакцией записать `kv.active = version`, перенести blobs, удалить старые и `staged:*`, записать `kv.notice = publishedAt`. Любая ошибка → удалить `staged:*`, `'failed'`; при `TypeError` от fetch → `'offline'`. `lastCheck` обновляется при любом ответе от сервера. `pendingNotice()` возвращает текст «Каталог обновлён до версии от ДД.ММ.ГГГГ», пока не вызван `ackNotice()`; на первой установке (раньше активной версии не было) notice не ставится.

- [ ] **Step 1: Failing tests** (fake-indexeddb, подменный `fetchFn`):
  - первая загрузка → `'updated'`, `current()` не null, `pendingNotice()` → null;
  - вторая версия → `'updated'`, текст notice равен `'Каталог обновлён до версии от 15.03.2027'` для `publishedAt: '2027-03-15T10:00:00Z'`, после `ackNotice()` → null;
  - **`keeps old version when download is truncated`**: PDF короче `pdfBytes` → `'failed'`, `current().catalog.version` остался старым, ключей `staged:*` нет;
  - fetch бросает `TypeError` → `'offline'`, текущая версия не изменилась;
  - та же версия → `'up-to-date'`, PDF повторно не скачивается (fetch вызван 1 раз).
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: staged catalog updates in IndexedDB`.

### Task 8: Закладки, недавние, свои файлы

**Files:** Create `src/app/userStore.ts`, `src/app/ownIndex.ts`, `tests/app/userStore.test.ts`

**Interfaces:**
- Consumes: `openDb`, `CatalogData`, `extractPages` (Task 1), `OwnPageText` (Task 6).
- Produces:
  - `type Target = { source: 'catalog'; articleId?: string; printed?: string; pdfPage: number } | { source: 'own'; fileId: string; pdfPage: number }`
  - `type Resolved = { ok: true; pdfPage: number } | { ok: false; reason: 'missing' }`
  - `addBookmark(t: Target, title: string)`, `removeBookmark(id: string)`, `listBookmarks(): Promise<{ id; title; target: Target }[]>`
  - `resolveTarget(t: Target, catalog: CatalogData): Resolved` — articleId → текущий `pdfPage` артикула, иначе `missing`; printed → страница с этим печатным номером, иначе `missing`; own → как есть (если файл удалён — `missing`).
  - `pushRecent(t: Target, title)` — дубликаты поднимаются наверх, максимум 20; `listRecents()`.
  - `addOwnFile(file: File): Promise<{ id: string; pages: number; hasText: boolean }>` — бросает `Error('Не удалось открыть PDF')` для повреждённого файла; `listOwnFiles()`, `removeOwnFile(id)` (удаляет и текст), `getOwnFile(id): Promise<Blob>`.
  - `indexOwnFile(id, onProgress?)` (`ownIndex.ts`) — постранично извлекает текст, по одной странице за `setTimeout(0)`, пишет в `ownText`; `loadOwnText(): Promise<OwnPageText[]>`.

- [ ] **Step 1: Failing tests**:
  - закладка с `articleId:'1052'` после смены каталога, где 1052 переехал на pdfPage 27 → `{ok:true, pdfPage:27}`;
  - **`marks bookmark missing`**: articleId отсутствует в новом каталоге → `{ok:false, reason:'missing'}`;
  - 25 вызовов `pushRecent` → в списке 20, последний добавленный первым; повтор той же цели не создаёт дубликат;
  - **`rejects corrupt pdf`**: `addOwnFile(new File(['not a pdf'], 'x.pdf'))` бросает «Не удалось открыть PDF», в `ownFiles` пусто;
  - PDF без текста (сгенерированный pdf-lib только с прямоугольником) → `hasText === false`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat: bookmarks, recents, own files`.

### Task 9: Вьюер страниц

**Files:** Create `src/app/pdf.ts`, `src/app/viewer/PdfPage.tsx`, `src/app/viewer/Viewer.tsx`, `src/app/viewer/canvasSize.ts`, `tests/app/canvasSize.test.ts`

**Interfaces:**
- Produces:
  - `loadPdf(blob: Blob): Promise<PDFDocumentProxy>` (legacy-сборка, worker через `new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url)`).
  - `fitScale(pageW: number, pageH: number, cssW: number, dpr: number, zoom: number): number` (`canvasSize.ts`) — масштаб рендера с ограничениями из Global Constraints.
  - `<Viewer doc pageCount initialPage highlight?: string[] header?: string printedOf: (pdfPage:number)=>string|null onPageChange(pdfPage) onBookmark() />`.
  - `<PdfPage doc pdfPage scale highlight? />` — canvas + текстовый слой pdf.js. При `highlight` ищет в текстовом слое span'ы, содержащие любой из номеров, добавляет класс `hl` (жёлтый фон) и прокручивает к первому из них.

Поведение `Viewer`: смонтированы только страницы `p-1, p, p+1`, остальные уничтожаются (`page.cleanup()`); свайп влево/вправо и кнопки ‹ › ; зум щипком 1–4× (перерисовка по `fitScale` после окончания жеста); вверху путь «IVAPER 70 › Створки › стр. 33» и кнопка ★.

- [ ] **Step 1: Failing test** `fitScale`: A5-страница 420×598, cssW 800, dpr 2, zoom 4 → `420*scale <= 4096` и `420*598*scale² <= 16e6`; zoom 1 → `scale === 800*2/420`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать `fitScale`, затем компоненты. **Step 4:** PASS.
- [ ] **Step 5:** Ручная проверка в `npm run dev` с `public-data` из Task 5: открыть pdfPage 25 с `highlight=['1052']`. Ожидается: «1052» подсвечен, листание работает, в DevTools → Memory не больше 3 canvas.
- [ ] **Step 6: Commit** `feat: pdf viewer with highlight and bounded rendering`.

### Task 10: Экраны и сборка приложения

**Files:** Create `src/main.tsx`, `src/app/App.tsx`, `src/app/screens/Home.tsx`, `Section.tsx`, `Bookmarks.tsx`, `MyFiles.tsx`, `Settings.tsx`, `src/app/styles.css`, `tests/app/screens.test.tsx` (Vitest + `@testing-library/preact`, jsdom)

**Interfaces:**
- Consumes: всё из Tasks 6–9, `TILES` из Task 3.
- Маршруты (hash): `#/` Home, `#/tile/:tileId`, `#/tile/:tileId/:system`, `#/view/catalog/:pdfPage?hl=<id>`, `#/view/own/:fileId/:pdfPage`, `#/bookmarks`, `#/files`, `#/settings`, `#/all` (дерево).

Экраны:
- **Home** (макет из спецификации 7.1): поиск; под ним, пока пустой запрос, плитки `TILES` (только те, у которых есть страницы) + «Весь каталог»; внизу «★ Закладки · Недавние», «📄 Мои файлы». Результаты: группа «Каталог» (`3486 Соединитель импоста… · IVAPER 70 · стр. 25`, ниже мелко «также: стр. 27, 35» по `alsoOn` в печатных номерах), группа «Мои файлы».
- **Section**: если у страниц плитки больше одной системы — список систем, иначе сразу список страниц «стр. N — раздел».
- **Bookmarks**: закладки (недоступные — серым с подписью «не найден в текущей версии») и недавние.
- **MyFiles**: «Добавить свой файл» (`<input type=file accept=application/pdf>`), список с отметкой «Мой», прогресс индексации, удаление; ошибки — текстом рядом с кнопкой.
- **Settings**: версия каталога, дата публикации, время последней проверки, кнопка «Проверить обновления».
- **Баннеры App**: notice обновления (закрывается крестиком → `ackNotice`); на iOS Safari без standalone — «Добавьте на экран Домой, чтобы каталог хранился надёжнее» (закрыть один раз навсегда, флаг в `kv`).
- При старте: `navigator.storage?.persist?.()`; `checkForUpdate` при старте и на событие `online`.
- Тексты состояний (точные): нет каталога и нет сети → «Каталог ещё не загружен. Подключитесь к интернету — он скачается автоматически.»; нет каталога, идёт загрузка → «Загружаем каталог…»; поиск без результатов → «Ничего не найдено»; свой файл без текста → «В этом файле нет текста — поиск по нему недоступен, просмотр работает.»
- Стили: минимальная высота элементов, по которым нажимают, — 48 px, базовый шрифт 18 px, контрастная светлая тема.

- [ ] **Step 1: Failing tests** (рендер с моками хранилищ):
  - **`shows offline-empty message`**: `current()` → null, `checkForUpdate` → `'offline'` → виден точный текст «Каталог ещё не загружен…»;
  - ввод «348» → ссылка на `#/view/catalog/25?hl=3486` (для фикстуры, где у 3486 pdfPage 25);
  - плитка «Штапик» видна, «Рольставни» не видна, если в фикстуре нет страниц Рольставен;
  - **`own scan shows no-text note`**: свой файл с `hasText:false` → виден точный текст про отсутствие текста;
  - notice показан, по крестику вызывается `ackNotice`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5:** `npm run build && npx vite preview`: пройти вручную поиск → страница → закладка → назад.
- [ ] **Step 6: Commit** `feat: app screens`.

### Task 11: PWA, офлайн и e2e

**Files:** Modify `vite.config.ts`; Create `public/icons/*` (192, 512, maskable), `e2e/offline.spec.ts`, `playwright.config.ts`

- [ ] **Step 1:** `VitePWA({ registerType: 'autoUpdate', manifest: { name: 'Каталог IVAPER 2027', short_name: 'Каталог', display: 'standalone', lang: 'ru', theme_color, background_color, icons }, workbox: { globPatterns: ['**/*.{js,css,html,svg,png,mjs}'], globIgnores: ['data/**'], navigateFallback: 'index.html' } })`. `data/**` не прекешируется: этим занимается `catalogStore`.
- [ ] **Step 2: Failing e2e** `e2e/offline.spec.ts` (Chromium, `npm run build && vite preview` как webServer): открыть приложение → дождаться «3486» в результатах поиска по «3486» → `context.setOffline(true)` → перезагрузить → снова найти «3486» → открыть → увидеть подсвеченный `.hl`. Второй сценарий: на мобильном viewport (Pixel 5) плитки помещаются без горизонтальной прокрутки.
- [ ] **Step 3:** Запустить `npx playwright test`, FAIL (до настройки PWA офлайн-перезагрузка не работает).
- [ ] **Step 4:** Донастроить. Запустить, PASS.
- [ ] **Step 5: Commit** `feat: PWA offline shell and e2e`.

### Task 12: Публикация через GitHub и инструкция

**Files:** Create `.github/workflows/deploy.yml`; Modify `README.md`

- [ ] **Step 1:** Workflow: триггеры `push` в `master` и `main` (локальная ветка сейчас `master`) и `workflow_dispatch`; Node 20; `npm ci` → `npm test` → `npm run build` (внутри `build-catalog`, при ошибке шаг падает, деплоя нет) → `actions/upload-pages-artifact` (`dist`) → `actions/deploy-pages`. `permissions: pages: write, id-token: write`. `concurrency: pages`.
- [ ] **Step 2:** README на русском, для ответственного без опыта программирования: адрес приложения; «Как выложить новую версию» (github.com → `catalog` → Add file → Upload files → файл **с именем `catalog.pdf`** → Commit changes → через 2–3 минуты зелёная галочка в Actions); «Что значит красный крестик» (новая версия не опубликована, у всех осталась старая; открыть сборку → Summary → список проблем); «Как поправить раздел или артикул» (примеры `overrides.json` для `pages`, `articles.hide`, `articles.rename`, `layout: generic`); для рабочих — «Как установить на телефон» (Android: меню → «Установить приложение»; iPhone: Поделиться → «На экран Домой»).
- [ ] **Step 3:** Проверка: `npx --yes @action-validator/cli .github/workflows/deploy.yml` (или `actionlint`, если установлен) без ошибок; локально `npm test && npm run build` проходит.
- [ ] **Step 4: Commit** `ci: GitHub Pages deploy and publishing guide`.
- [ ] **Step 5:** Сообщить пользователю: репозиторий нужно запушить на GitHub и включить Settings → Pages → Source: GitHub Actions. Это делает пользователь, сами не пушим.
