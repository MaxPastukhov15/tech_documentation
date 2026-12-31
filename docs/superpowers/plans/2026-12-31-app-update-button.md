# Кнопка «Обновить» для новой версии приложения: план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Приложение само находит новую версию на GitHub Pages и по нажатию «Обновить» сразу переходит на неё; каталог по-прежнему обновляется сам.

**Architecture:** Service worker переводится с `autoUpdate` на `prompt`. Новый модуль `src/app/appUpdate.ts` оборачивает `registerSW` из `virtual:pwa-register`, отдаёт состояние «обновление ждёт» и `apply()`. `App` получает его через `AppDeps` (как `catalog`/`thumbs`), показывает полоску на главном экране и кнопку в «Настройках».

**Tech Stack:** Preact, vite-plugin-pwa 2 (`virtual:pwa-register`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-app-update-button-design.md`

## Global Constraints

- Минимальные устройства: Android 8+ / Chrome 80+, iOS 15+. `build.target` = `['chrome80', 'safari15']`.
- Весь интерфейс на русском.
- Каталог (PDF + данные) скачивается и переключается сам, как сейчас (`catalogStore.checkForUpdate`); новая логика его не откладывает и не меняет.
- Перезагрузка страницы — только по нажатию «Обновить», никогда сама.
- Кнопка/полоска появляются только когда новый service worker полностью установлен (`registration.waiting`).
- Офлайн-работа и сохранённый каталог не меняются; существующие e2e в `e2e/offline.spec.ts` остаются зелёными.
- Тесты запускать из `C:\dev\pwa` (диск заглавной буквой): `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e`.

## Review Focus

1. **Нет сети при проверке.** Ожидается: «Нет сети», кнопка «Обновить» не появляется, приложение работает. Тест: Task 1, `check reports offline when update() rejects`.
2. **Обновление нашлось, пока рабочий смотрит страницу.** Ожидается: страница не перезагружается сама, появляется полоска. Тест: Task 1, `onNeedRefresh marks update available without reloading`; Task 2, `home shows update banner when app update is available`.
3. **Браузер без service worker / dev-режим.** Ожидается: `check()` → `'none'`, ничего не падает. Тест: Task 1, `without service worker check resolves none`.
4. **После «Обновить» приложение открылось заново.** Ожидается: в «Настройках» видно «Приложение обновлено» один раз. Тест: Task 2, `settings shows app updated once after apply`.
5. **Каталог и приложение обновились одновременно.** Ожидается: сообщение называет оба. Тест: Task 2, `check result names both catalog and app`.

---

### Task 1: Модуль обновления приложения

**Files:**
- Create: `src/app/appUpdate.ts`
- Modify: `vite.config.ts` (`registerType: 'prompt'`, `injectRegister: false`), `src/main.tsx` (создать и передать в `deps.appUpdate`), `src/vite-env.d.ts` или `tsconfig.json` (типы `vite-plugin-pwa/client`)
- Test: `tests/app/appUpdate.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type AppUpdateResult = 'available' | 'none' | 'offline';
  export interface AppUpdate {
    available(): boolean;
    subscribe(fn: () => void): () => void;
    check(): Promise<AppUpdateResult>;
    apply(): Promise<void>;          // пишет флаг 'appUpdated', затем updateSW(true)
    consumeUpdatedFlag(): Promise<boolean>; // true один раз после apply+reload
  }
  export function createAppUpdate(opts: {
    register: typeof import('virtual:pwa-register').registerSW; // подменяется в тестах
    flags: { get(k: string): Promise<boolean>; set(k: string): Promise<void>; clear(k: string): Promise<void> };
  }): AppUpdate;
  ```
  `register` вызывается один раз внутри `createAppUpdate` с `{ onNeedRefresh, onRegisteredSW }`; `check()` вызывает `registration.update()` у полученной регистрации, затем отвечает по `registration.waiting`/флагу `onNeedRefresh`. Без регистрации (нет SW, dev) — `'none'`. `update()` отклонён (`TypeError`/нет сети) — `'offline'`.
- `AppDeps.flags` получает метод `clear(key)` (удаляет ключ из `kv`) — нужен для `consumeUpdatedFlag`.

- [ ] **Step 1: Тесты** в `tests/app/appUpdate.test.ts` с поддельным `register` (сохраняет колбэки, отдаёт поддельную регистрацию `{ update: vi.fn(), waiting: null }`):
  - `onNeedRefresh marks update available without reloading` — вызвать сохранённый `onNeedRefresh`; `available()` = true, подписчик вызван, `updateSW` не вызван.
  - `check returns available when a worker is waiting` — `update` резолвится, `waiting` не null → `'available'`.
  - `check returns none when nothing is waiting` → `'none'`.
  - `check reports offline when update() rejects` — `update` отклоняется `TypeError` → `'offline'`, `available()` = false.
  - `without service worker check resolves none` — `onRegisteredSW` не вызывался → `'none'`.
  - `apply sets flag then calls updateSW(true)` — порядок: `flags.set('appUpdated')` до `updateSW(true)`.
  - `consumeUpdatedFlag returns true once` — после set: true, затем false (флаг очищен).
- [ ] **Step 2:** `npx vitest run tests/app/appUpdate.test.ts` → FAIL (модуля нет).
- [ ] **Step 3:** Реализовать `src/app/appUpdate.ts`; `vite.config.ts`: `registerType: 'prompt'`, `injectRegister: false`; в `main.tsx` создать `createAppUpdate({ register: registerSW, flags })` и передать как `deps.appUpdate`; добавить `flags.clear`. `AppDeps.appUpdate?: AppUpdate` (необязательный — без него обновления приложения не ищутся).
- [ ] **Step 4:** `npx vitest run tests/app/appUpdate.test.ts` → PASS; `npm run typecheck` → без ошибок; `npm run build` → в `dist/` есть `sw.js`, в `dist/index.html` нет `registerSW.js`.
- [ ] **Step 5: Commit** `feat(app): app update module with prompt service worker`.

### Task 2: Полоска, кнопка «Обновить» и сообщения

**Files:**
- Modify: `src/app/App.tsx`, `src/app/screens/Settings.tsx`
- Test: `tests/app/screens.test.tsx` (или новый `tests/app/appUpdateUi.test.tsx`), `e2e/offline.spec.ts`

**Interfaces:**
- Consumes: `AppUpdate`, `AppUpdateResult` из Task 1; `AppDeps.appUpdate?`.
- `Settings` получает пропсы `appUpdateAvailable: boolean`, `appUpdated: boolean`, `onApply: () => void`.

Тексты (точно):
- Полоска: `Доступна новая версия приложения` + кнопка `Обновить`.
- Результат проверки, если есть новая версия приложения: `Есть новая версия приложения`; если вместе с каталогом: `Каталог обновлён. Есть новая версия приложения`.
- После перезапуска: `Приложение обновлено`.
- Кнопка в «Настройках» под результатом: `Обновить` (видна, пока `available()`).

- [ ] **Step 1: Тесты** (рендер `App`/`Settings` с поддельным `AppUpdate`, как существующие тесты экранов):
  - `home shows update banner when app update is available` — после `onNeedRefresh`-подобного переключения поддельного `available()` и вызова подписчика на главном экране есть текст полоски; нажатие `Обновить` вызывает `apply()`.
  - `check result names both catalog and app` — `catalog.checkForUpdate` → `'updated'`, `appUpdate.check` → `'available'` → в «Настройках» после нажатия «Проверить обновления» текст `Каталог обновлён. Есть новая версия приложения` и кнопка `Обновить`.
  - `catalog-only result unchanged` — `appUpdate.check` → `'none'` → тексты как сейчас (`Каталог обновлён` / `У вас последняя версия`).
  - `settings shows app updated once after apply` — `consumeUpdatedFlag` → true → `Приложение обновлено`.
  - `no appUpdate dep keeps app working` — без `deps.appUpdate` нет полоски, проверка каталога как раньше.
- [ ] **Step 2:** `npx vitest run tests/app` → новые FAIL.
- [ ] **Step 3:** `App.tsx`: подписка на `appUpdate`, полоска в стиле существующих `.banner` (без крестика; кнопка `Обновить`), `check()` запускает `store.checkForUpdate` и `appUpdate.check()` параллельно и склеивает текст; при старте и событии `online` также вызывается `appUpdate.check()`; `consumeUpdatedFlag()` при старте. `Settings.tsx`: строка `Приложение обновлено`, кнопка `Обновить` → `onApply`.
- [ ] **Step 4:** e2e в `e2e/offline.spec.ts`: `fresh install shows no update banner` — после загрузки и активации SW полоски нет; существующие офлайн-тесты зелёные (SW теперь регистрируется из кода — проверить, что `navigator.serviceWorker.controller` по-прежнему появляется после перезагрузки).
- [ ] **Step 5:** `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` → всё зелёное. Дописать абзац в `docs/how-it-works.md` (раздел про обновления: каталог сам, приложение по кнопке).
- [ ] **Step 6: Commit** `feat(app): update button and banner for new app version`.

### Task 3: Держать PDF открытым между переходами + повторный замер

Добавлено по просьбе пользователя после замеров Task 11 (переход по артикулу и открытие страницы каждый раз заново читают и разбирают PDF; просмотрщик, превью и миниатюры открывают каждый свою копию).

**Files:**
- Create: `src/app/pdfCache.ts`
- Modify: `src/app/screens/View.tsx`, `src/app/preview/PreviewOverlay.tsx`, `src/app/thumbs/thumbService.ts`, `src/app/App.tsx` (сброс при смене набора PDF)
- Test: `tests/app/pdfCache.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PdfCache {
    /** Один открытый документ на Blob; повторный вызов с тем же Blob отдаёт тот же Promise. */
    get(blob: Blob): Promise<PDFDocumentProxy>;
    /** Закрывает документы, чьих Blob нет в списке (после обновления каталога). */
    retain(blobs: Blob[]): void;
    dispose(): void;
  }
  export function createPdfCache(open?: (blob: Blob) => Promise<PDFDocumentProxy>): PdfCache; // по умолчанию loadPdf
  ```
  Кэш живёт в `App` (создаётся один раз, передаётся через контекст или пропсы рядом с `pdfs`), при смене `data.pdfs` вызывается `retain(Object.values(pdfs))`. Ключ — сам объект `Blob` (`Map<Blob, Promise>`). Ошибка открытия удаляет запись, чтобы следующий `get` попробовал снова.
- Потребители (`View`, `PreviewOverlay`, `thumbService`) больше не вызывают `loadingTask.destroy()` у документа сами; закрывает только кэш.

- [ ] **Step 1: Тесты** `tests/app/pdfCache.test.ts` с поддельным `open`:
  - `same blob opens once` — два `get(b)` → `open` вызван 1 раз, тот же результат.
  - `different blobs open separately`.
  - `retain closes documents not in the list` — `destroy` вызван у выпавшего, не у оставшегося; следующий `get` выпавшего открывает заново.
  - `failed open is retried` — первый `open` отклонён, второй `get` вызывает `open` снова.
  - `dispose closes all`.
- [ ] **Step 2:** `npx vitest run tests/app/pdfCache.test.ts` → FAIL.
- [ ] **Step 3:** Реализовать `pdfCache.ts`, перевести `View`, `PreviewOverlay`, `thumbService` на общий кэш; `App` создаёт кэш и вызывает `retain`/`dispose`. Существующие тесты `thumbService`, экранов — подстроить под инъекцию кэша, поведение не менять.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` → всё зелёное.
- [ ] **Step 5: Повторный замер** тем же скриптом, что в Task 11 (`C:\Users\Maksim\AppData\Local\Temp\claude\s\849746082988\scratchpad\perf.cjs`; если его нет — воспроизвести по методике из `.superpowers/sdd/2026-12-31-two-documents-preview-links/task-11-report.md`), прогоны 1× и 6×. Сохранить `task-3-perf.json` в workspace этого плана и в отчёте таблицу «было (task-11-perf.json) → стало» по всем пяти группам, особенно: открыть 2.09, открыть 2027 стр. 33, переход по 1702, пик памяти.
- [ ] **Step 6: Commit** `perf(app): share one open PDF per document`.
