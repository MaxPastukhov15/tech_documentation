# Лента страниц, оглавление под поиском, «Главная»: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Просмотр становится вертикальной лентой страниц, оглавления переезжают под поиск, «‹ Главная» не ломает системное «назад», страницы 2021 с двумя разделами подписаны обоими.

**Architecture:** Парсер обзора 2021 собирает подпись из всех заголовков страницы. Главный экран меняет порядок блоков; навигация получает номер шага в `history.state` и функцию `goHome`. `Viewer` переписывается на виртуализированную ленту: заглушки по размерам страниц, IntersectionObserver выбирает, какие `PdfPage` смонтированы.

**Tech Stack:** Preact, pdfjs-dist legacy, Vitest (jsdom), Playwright, tsx.

**Spec:** `docs/superpowers/specs/2027-01-01-ribbon-toc-home-design.md`

## Global Constraints

- Минимальные устройства: Android 8+ / Chrome 80+, iOS 15+. `build.target` = `['chrome80', 'safari15']`. pdf.js только из `pdfjs-dist/legacy/build/pdf.mjs`. Без OffscreenCanvas; без API новее Chrome 80 / Safari 15 (например `replaceChildren`, CSS `inset`, flex `gap` для важной раскладки).
- Весь интерфейс на русском. Страница в коде — `pdfPage` (с 1) плюс `doc` (`"2021"`/`"2027"`).
- Порядок документов — как в `catalog/documents.json`: сначала `2021`, потом `2027`.
- Подпись страницы: 2027 — `стр. <printed>`; 2021 с кодом — код (`2.09`); 2021 без кода — `с. <pdfPage>`.
- Canvas в памяти ленты: не больше 4 страниц одновременно; сторона canvas ≤ 4096 px, площадь ≤ 16·10⁶ px. Фоновая очередь миниатюр — не больше одной страницы.
- Общий кэш PDF и правила памяти (закрытие в фоне; закрытие при уходе из просмотра после > 20 отрисованных страниц) не меняются.
- Файлы данных в `public/data/` не коммитятся.
- Команды из `C:\dev\pwa` (диск заглавной буквой): `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e`.
- Коммиты заканчиваются строкой `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; не пушить.

## Review Focus

1. **Быстрая прокрутка ленты пальцем по 100+ страницам на слабом телефоне.** Ожидается: смонтировано ≤ 4 canvas, память не растёт, ничего не падает. Тест: Task 3, `ribbon keeps at most four pages rendered while scrolling`.
2. **Переход по артикулу со страницы в середине ленты и «Вернуться».** Ожидается: возврат на ту страницу ленты, где нажали. Тест: Task 3, e2e `offline: open 2.09, tap 1702, return by button and by system back` (обновлённый).
3. **Открытие по прямой ссылке (не с главной) и «‹ Главная».** Ожидается: главный экран, без выхода из приложения и без ошибок. Тест: Task 2, `goHome replaces when the app was not opened at home`.
4. **Дорисовка страницы над текущей.** Ожидается: видимая страница не прыгает. Тест: Task 3, `placeholders keep page height so scroll does not jump`.
5. **Возврат из фона в ленту (документ закрыт и открыт заново).** Ожидается: позиция и масштаб сохранены, страницы перерисованы. Тест: Task 3, `ribbon keeps scroll position when the document is reopened`.

---

### Task 1: Подпись страниц 2021 с несколькими разделами

**Files:**
- Modify: `src/parser/obzorDoc.ts` (`headingTiles`, `parsePages`)
- Test: `tests/parser/obzorDoc.test.ts`

**Interfaces:**
- Produces: `PageInfo.section` для 2021 — заголовки страницы через `, ` в порядке чтения, слово заголовка как напечатано с заглавной первой буквой (`ШТУЛЬП IVAPER 70` → `Штульп`; `СОВМЕСТИМОСТЬ АРМИРОВАНИЙ` → `Совместимость армирований`; без `IVAPER …`). Страница без заголовка, продолжающая главу: `section` и `tiles` — только последнего раздела предыдущей страницы.

- [ ] **Step 1: Тесты** (синтетические страницы, как в существующих тестах файла, и реальный PDF, если тесты файла уже его используют):
  - `page with two headings lists both in section` — строки `ШТУЛЬП IVAPER 70`, …, `ШТАПИК IVAPER 70` → `section === 'Штульп, Штапик'`, `tiles` = `['impost','shtapik']`.
  - `continuation page takes only the last section` — следующая страница той же главы без заголовка → `section === 'Штапик'`, `tiles` = `['shtapik']`.
  - `single heading keeps tile label` — `РАМЫ IVAPER 70` → `section === 'Рамы'`.
  - реальный PDF: 2.10 → `Штульп, Штапик`; 3.06 → `Импост, Штапик`.
- [ ] **Step 2:** `npx vitest run tests/parser/obzorDoc.test.ts` → новые FAIL.
- [ ] **Step 3:** Реализовать; `npm run build` (каталог пересобирается) без новых предупреждений гейта.
- [ ] **Step 4:** `npm test`, `npm run typecheck` → зелёные.
- [ ] **Step 5: Commit** `fix(parser): list every section on a 2021 page`.

### Task 2: Оглавления под поиском и «‹ Главная» по истории

**Files:**
- Modify: `src/app/screens/Home.tsx`, `src/app/router.ts`, `src/app/App.tsx` (ссылка «‹ Главная»), места, пишущие `history.state` (`src/app/screens/View.tsx`, `src/app/preview/PreviewOverlay.tsx`) — сохранять номер шага
- Test: `tests/app/router.test.ts`, `tests/app/screens.test.tsx`, `e2e/offline.spec.ts`

**Interfaces:**
- Produces (в `router.ts`):
  ```ts
  /** Номер шага записи истории от главного экрана; undefined — вкладка открыта не с главной. */
  export function stepOf(state: unknown): number | undefined;
  /** Кладёт номер шага в state, не теряя других полей. */
  export function withStep(state: unknown, step: number): object;
  export function goHome(h: Pick<History, 'state' | 'go'>, loc: Pick<Location, 'replace'>): void;
  ```
  На `hashchange` приложение проставляет записи шаг (предыдущий + 1) через `history.replaceState(withStep(...))`; главный экран при старте — шаг 0. `goHome`: если `stepOf(h.state)` > 0 — `h.go(-step)`; если 0 — ничего; иначе `loc.replace('#/')`. Существующие `replaceState({ fromLink: true })` и `pushState({ preview: true })` должны сохранять шаг (через `withStep`).
- «‹ Главная» — обработчик клика с `preventDefault()` и `goHome(history, location)`; `href="#/"` остаётся.

- [ ] **Step 1: Тесты:**
  - `goHome goes back to the home entry` — state `{ step: 3 }` → `go(-3)`.
  - `goHome replaces when the app was not opened at home` — state `null` → `replace('#/')`, `go` не вызван.
  - `withStep keeps other state fields` — `withStep({ fromLink: true }, 2)` → `{ fromLink: true, step: 2 }`.
  - `home shows tables of contents under search` — в `Home` строки «Оглавление 2021», «Оглавление 2027» идут после поля поиска и до первой плитки (порядок DOM); при запросе скрыты.
  - e2e `home button does not lead back into the catalog`: `/` → плитка «Импост» → IVAPER 70 → 2.09 → клик «‹ Главная» → адрес `#/` (или пустой хеш) и видны плитки → `page.goBack()` → адрес не `#/view/…`.
- [ ] **Step 2:** `npx vitest run tests/app/router.test.ts tests/app/screens.test.tsx` → новые FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` → зелёные.
- [ ] **Step 5: Commit** `feat(app): tables of contents under search; home button walks history`.

### Task 3: Лента страниц в просмотре

**Files:**
- Modify: `src/app/viewer/Viewer.tsx`, `src/app/viewer/viewer.css`, при необходимости `src/app/viewer/PdfPage.tsx`, `src/app/screens/View.tsx`
- Create (если удобно): `src/app/viewer/ribbon.ts` — чистая логика (какие страницы монтировать, какая текущая, смещение страницы по высотам)
- Test: `tests/app/ribbon.test.ts(x)`, `tests/app/linkLayer.test.tsx`/`screens.test.tsx` (подстроить), `e2e/offline.spec.ts`, `e2e/links.spec.ts`

**Interfaces:**
- Consumes: `PdfPage` (рисует одну страницу со слоями текста/ссылок, вызывает `countRender`), `fitScale`, общий кэш PDF (документ приходит пропсом `doc`, может смениться на переоткрытый — позицию и масштаб сохранять).
- `ViewerProps` не меняются по смыслу: `initialPage` — к какой странице прокрутить при открытии; `onPageChange(pdfPage)` — вызывается при смене текущей страницы (середина экрана), без перемонтирования; `highlight` — прокрутка к подсвеченному номеру один раз при открытии.
- Разметка: каждая страница — `.viewer-slot` фиксированной высоты (по размеру страницы и ширине экрана × масштаб), текущая дополнительно `.cur`; подпись текущей страницы остаётся в `.viewer-nav span` (кнопки ‹ › удалены). Это сохраняет селекторы e2e.
- Размеры страниц: для заглушек нужна высота каждой страницы до отрисовки. Брать `getViewport({ scale: 1 })` страниц по мере надобности, а до получения — размер первой страницы (пересчитать смещение так, чтобы видимая страница не прыгала).
- Прокрутка: на масштабе 1 — нативная вертикальная (`touch-action: pan-y`), масштаб двумя пальцами — как сейчас (живое превью через transform, перерисовка по окончании жеста), при масштабе > 1 панорама в обе стороны. Горизонтальный свайп страниц удалён.

- [ ] **Step 1: Тесты** (jsdom + поддельный IntersectionObserver/размеры; поддельный `doc` c `getPage`):
  - `ribbon keeps at most four pages rendered while scrolling` — прокрутка через 50 страниц; одновременно смонтировано ≤ 4 `PdfPage`.
  - `ribbon scrolls to the initial page on open` — `initialPage: 30` → верх 30-й страницы в видимой области.
  - `current page follows the middle of the viewport` — прокрутка → `onPageChange` с новой страницей, у неё `.cur`, компонент не перемонтирован.
  - `placeholders keep page height so scroll does not jump` — у несмонтированной страницы высота как у нарисованной.
  - `ribbon keeps scroll position when the document is reopened` — смена пропса `doc` на новый объект → `scrollTop` и масштаб те же.
  - `no page buttons and horizontal swipe does not change page`.
  - e2e (offline.spec): `scrolling down from 2.09 reaches 2.10 and updates the address` — открыть 2.09, прокрутить ленту колесом/`scrollTop`, подпись `2.10`, адрес `#/view/2021/<pdfPage 2.10>` через replace (история не растёт: `goBack` ведёт в список раздела).
  - Обновить существующие e2e/юнит-тесты, опиравшиеся на кнопки/свайп (переход по 1702 и возврат должны остаться зелёными).
- [ ] **Step 2:** `npx vitest run tests/app` → новые FAIL.
- [ ] **Step 3:** Реализовать ленту.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` → зелёные.
- [ ] **Step 5: Замер** (скрипты прошлых замеров: `C:\Users\Maksim\AppData\Local\Temp\claude\s\849746082988\scratchpad\perf3.cjs` и соседние; методика — `.superpowers/sdd/2026-12-31-app-update-button/task-3-report.md`): 1× и 6×, экран 360×640 — время до первой страницы при открытии 2.09, переход по 1702, прокрутка ленты через 30 страниц (кадры: медиана, p95, > 50 мс; long tasks), память процесса renderer до/после прокрутки. Сравнить с `task-3-perf-mixed.json`. Таблица в отчёте.
- [ ] **Step 6: Commit** `feat(viewer): vertical ribbon of pages`.
