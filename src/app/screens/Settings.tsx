import { useContext, useEffect, useState } from 'preact/hooks';
import type { CatalogData } from '../../parser/types';
import { fmtDateTime } from '../router';
import { ThumbContext } from '../thumbs/Thumb';

interface Props {
  catalog: CatalogData | null;
  lastCheck: string | null;
  onCheck: () => Promise<string>;
  appUpdateAvailable: boolean;
  appUpdated: boolean;
  onApply: () => void;
}

function ThumbProgress() {
  const thumbs = useContext(ThumbContext);
  const [, setDone] = useState(0);
  useEffect(() => {
    if (!thumbs) return;
    const update = () => setDone(thumbs.progress().done);
    const unsubscribe = thumbs.subscribe(update);
    update();
    return unsubscribe;
  }, [thumbs]);
  if (!thumbs) return null;
  const { done, total } = thumbs.progress();
  return <tr><th>Превью</th><td>готово {done} из {total}</td></tr>;
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',');

export function Settings({ catalog, lastCheck, onCheck, appUpdateAvailable, appUpdated, onApply }: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const run = async () => {
    setBusy(true);
    try { setResult(await onCheck()); } finally { setBusy(false); }
  };
  const bytes = catalog?.documents.reduce((sum, d) => sum + d.pdfBytes, 0) ?? 0;
  return (
    <div class="screen">
      <h1>Настройки</h1>
      <table class="status">
        <tbody>
          <tr><th>Каталог</th><td>{catalog ? `от ${fmtDateTime(catalog.publishedAt).slice(0, 10)}` : 'не загружен'}</td></tr>
          {catalog && <tr><th>Размер</th><td>{megabytes(bytes)} МБ</td></tr>}
          <ThumbProgress />
          <tr><th>Последняя проверка</th><td>{lastCheck ? fmtDateTime(lastCheck) : 'ещё не было'}</td></tr>
          <tr>
            <th>Приложение</th>
            <td>{appUpdated ? 'обновлено' : appUpdateAvailable ? 'доступна новая версия' : 'актуально'}</td>
          </tr>
        </tbody>
      </table>
      <button class="button" disabled={busy} onClick={run}>Проверить обновления</button>
      {result && <p class="note">{result}</p>}
      {appUpdateAvailable && <button class="button" onClick={onApply}>Обновить</button>}
    </div>
  );
}
