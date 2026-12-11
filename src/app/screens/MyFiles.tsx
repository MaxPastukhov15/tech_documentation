import { useEffect, useState } from 'preact/hooks';
import type { OwnFileInfo, UserStore } from '../userStore';
import { viewOwnHref } from '../router';

interface Props {
  user: UserStore;
  indexOwnFile: (id: string, onProgress: (done: number, total: number) => void) => Promise<void>;
}

export function MyFiles({ user, indexOwnFile }: Props) {
  const [files, setFiles] = useState<OwnFileInfo[]>([]);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');

  const load = async () => setFiles(await user.listOwnFiles());
  useEffect(() => { load().catch(() => {}); }, []);

  const onPick = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setError('');
    try {
      setProgress('Добавляем файл…');
      const { id, hasText } = await user.addOwnFile(file);
      await load();
      if (hasText) {
        await indexOwnFile(id, (d, t) => setProgress(`Индексация: ${d} из ${t}`));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить файл');
    } finally {
      setProgress('');
      await load().catch(() => {});
    }
  };

  const remove = async (id: string) => {
    await user.removeOwnFile(id);
    await load();
  };

  return (
    <div class="screen">
      <h1>Мои файлы</h1>
      <label class="button">
        Добавить свой файл
        <input type="file" accept="application/pdf" hidden onChange={onPick} />
      </label>
      {error && <span class="error"> {error}</span>}
      {progress && <p class="note">{progress}</p>}
      {files.length === 0 && !progress && <p class="note">Своих файлов пока нет</p>}
      {files.map(f => (
        <div class="row-wrap" key={f.id}>
          <div class="file">
            <a class="row" href={viewOwnHref(f.id, 1)}>
              <span>{f.name} <b class="badge">Мой</b></span>
              <small>{f.pages} стр.</small>
            </a>
            {!f.hasText && (
              <p class="note">В этом файле нет текста — поиск по нему недоступен, просмотр работает.</p>
            )}
          </div>
          <button class="small" aria-label="Удалить файл" onClick={() => remove(f.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}
