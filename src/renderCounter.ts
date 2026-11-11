/**
 * Render counting for performance measurement (PERF.md). Inactive unless the page was opened with
 * `?diagnostics`; then each call increments `window.__MWS_RENDERS__[name]`.
 */
const enabled = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('diagnostics');
const counts: Record<string, number> = {};
if (enabled) (window as unknown as { __MWS_RENDERS__: Record<string, number> }).__MWS_RENDERS__ = counts;

export function countRender(name: string): void {
  if (enabled) counts[name] = (counts[name] ?? 0) + 1;
}
