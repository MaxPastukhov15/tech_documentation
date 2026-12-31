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
  return <p>Превью: готово {done} из {total}</p>;
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',');

export function Settings({ catalog, lastCheck, onCheck, appUpdateAvailable, appUpdated, onApply }: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const run = async () => {
    setBusy(true);
    try { setResult(await onCheck()); } finally { setBusy(false); }
  };
  return (
    <div class="screen">
      <h1>Настройки</h1>
      {appUpdated && <p class="note" role="status">Приложение обновлено</p>}
      <p>Версия каталога: {catalog ? catalog.version : 'нет'}</p>
      {catalog?.documents.map(d => (
        <p key={d.id}>
          {`${d.title} — опубликован ${fmtDateTime(catalog.publishedAt).slice(0, 10)}, ${megabytes(d.pdfBytes)} МБ`}
        </p>
      ))}
      <ThumbProgress />
      <p>Последняя проверка: {lastCheck ? fmtDateTime(lastCheck) : 'ещё не было'}</p>
      <button class="button" disabled={busy} onClick={run}>Проверить обновления</button>
      {result && <p class="note">{result}</p>}
      {appUpdateAvailable && <button class="button" onClick={onApply}>Обновить</button>}
    </div>
  );
}
