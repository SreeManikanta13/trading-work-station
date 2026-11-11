/** URL of this app showing the given screen (0-based index; the URL uses 1-based `?screen=N`). */
export function screenUrl(index: number): string {
  const url = new URL(window.location.href);
  url.searchParams.set('screen', String(index + 1));
  return url.toString();
}

/** Screen index for this window, read from `?screen=N`. Defaults to the first screen. */
export function readScreenIndex(): number {
  const value = Number(new URLSearchParams(window.location.search).get('screen'));
  return Number.isInteger(value) && value >= 1 ? value - 1 : 0;
}
