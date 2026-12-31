/**
 * `hidden`: the app went to the background or the page is being put away.
 * `shown`: it is back. Returns the function that stops watching.
 */
export function watchVisibility(shown: () => void, hidden: () => void = () => {}): () => void {
  const onChange = () => (document.visibilityState === 'hidden' ? hidden() : shown());
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('pagehide', hidden);
  window.addEventListener('pageshow', shown);
  return () => {
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener('pagehide', hidden);
    window.removeEventListener('pageshow', shown);
  };
}
