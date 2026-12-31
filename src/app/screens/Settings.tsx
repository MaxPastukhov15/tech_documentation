import { useState } from 'preact/hooks';
import type { CatalogData } from '../../parser/types';
import { fmtDateTime } from '../router';

interface Props {
  catalog: CatalogData | null;
  lastCheck: string | null;
  onCheck: () => Promise<string>;
}

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',');

export function Settings({ catalog, lastCheck, onCheck }: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const run = async () => {
    setBusy(true);
    try { setResult(await onCheck()); } finally { setBusy(false); }
  };
  return (
    <div class="screen">
      <h1>Настройки</h1>
      <p>Версия каталога: {catalog ? catalog.version : 'нет'}</p>
      {catalog?.documents.map(d => (
        <p key={d.id}>
          {`${d.title} — опубликован ${fmtDateTime(catalog.publishedAt).slice(0, 10)}, ${megabytes(d.pdfBytes)} МБ`}
        </p>
      ))}
      <p>Последняя проверка: {lastCheck ? fmtDateTime(lastCheck) : 'ещё не было'}</p>
      <button class="button" disabled={busy} onClick={run}>Проверить обновления</button>
      {result && <p class="note">{result}</p>}
    </div>
  );
}
