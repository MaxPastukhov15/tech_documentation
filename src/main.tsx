import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App, type AppDeps } from './app/App';
import { openDb } from './app/db';
import { createAppUpdate } from './app/appUpdate';
import { createCatalogStore } from './app/catalogStore';
import { createUserStore } from './app/userStore';
import { indexOwnFile, loadOwnText } from './app/ownIndex';
import { createThumbStore } from './app/thumbs/thumbStore';
import './app/styles.css';

function showText(text: string) {
  const el = document.getElementById('app');
  if (el) el.textContent = text;
}

async function start() {
  const db = await openDb(undefined, () => showText('Закройте другие окна приложения, чтобы продолжить запуск.'));
  showText(''); // the message above, if it was shown
  const flags: AppDeps['flags'] = {
    get: async key => (await db.get('kv', key)) === true,
    set: async key => { await db.put('kv', true, key); },
    clear: async key => { await db.delete('kv', key); },
  };
  const deps: AppDeps = {
    catalog: createCatalogStore(db),
    user: createUserStore(db),
    thumbs: createThumbStore(db),
    baseUrl: import.meta.env.BASE_URL,
    flags,
    appUpdate: createAppUpdate({ register: registerSW, flags }),
    loadOwnText: () => loadOwnText(db),
    indexOwnFile: (id, onProgress) => indexOwnFile(db, id, onProgress),
  };
  render(<App deps={deps} />, document.getElementById('app')!);
}

start().catch(() => showText('Не удалось запустить приложение: хранилище недоступно.'));
