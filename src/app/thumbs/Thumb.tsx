import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import type { ThumbService } from './thumbService';

export const ThumbContext = createContext<ThumbService | null>(null);

const holds = new WeakMap<ThumbService, number>();

/** Keeps the queue paused until the returned release is called; several holders may overlap. */
export function holdThumbs(service: ThumbService): () => void {
  const n = holds.get(service) ?? 0;
  holds.set(service, n + 1);
  if (n === 0) service.pause();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = holds.get(service)! - 1;
    holds.set(service, left);
    if (left === 0) service.resume();
  };
}

/** No background drawing while a list is moving. */
export function usePauseWhileScrolling(ms = 500) {
  const service = useContext(ThumbContext);
  useEffect(() => {
    if (!service) return;
    let release: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { clearTimeout(timer); release?.(); release = undefined; };
    const onScroll = () => {
      release ??= holdThumbs(service);
      clearTimeout(timer);
      timer = setTimeout(stop, ms);
    };
    // capture: scroll events of the list container do not bubble
    window.addEventListener('scroll', onScroll, true);
    return () => { window.removeEventListener('scroll', onScroll, true); stop(); };
  }, [service]);
}

const seen = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | null = null;
let observerClass: typeof IntersectionObserver | null = null;

/** Calls `cb` every time `el` comes into view (at once where that cannot be told). */
function watch(el: Element, cb: () => void): () => void {
  if (typeof IntersectionObserver !== 'function') { cb(); return () => {}; }
  if (!observer || observerClass !== IntersectionObserver) {
    observerClass = IntersectionObserver;
    // one observer for all rows: it reports them together, top to bottom. Every visible request
    // goes to the front of the queue, so ask bottom-up to have them drawn top-down.
    observer = new IntersectionObserver(entries => {
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].isIntersecting) seen.get(entries[i].target)?.();
      }
    });
  }
  const io = observer;
  seen.set(el, cb);
  io.observe(el);
  return () => { seen.delete(el); io.unobserve(el); };
}

interface Props { doc: string; pdfPage: number; label: string }

/** Small picture of a page; a grey box with the page label until it is drawn. */
export function Thumb({ doc, pdfPage, label }: Props) {
  const service = useContext(ThumbContext);
  const box = useRef<HTMLSpanElement>(null);
  const [, redraw] = useState<string | null>(null);
  const url = service?.url(doc, pdfPage) ?? null;

  useEffect(() => {
    if (!service) return;
    // only the thumb whose own URL changed renders again
    const update = () => redraw(service.url(doc, pdfPage));
    const unsubscribe = service.subscribe(update);
    update();
    const unwatch = watch(box.current!, () => service.want(doc, pdfPage, true));
    return () => { unsubscribe(); unwatch(); };
  }, [service, doc, pdfPage]);

  return (
    <span class="thumb" ref={box} aria-hidden="true" data-label={url ? undefined : label}>
      {url && <img src={url} alt="" draggable={false} />}
    </span>
  );
}
