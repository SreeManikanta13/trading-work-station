import { useEffect, useState, type RefObject } from 'react';

/**
 * Number of fixed-height rows that fit in an element, plus `buffer`, kept up to date as the panel
 * is resized. Rendering only visible rows avoids DOM work for rows that are clipped anyway: with
 * busy symbols this was the largest rendering cost (see PERF.md).
 *
 * Returns `fallback` until measured and where ResizeObserver is unavailable (e.g. jsdom).
 */
export function useVisibleRows(
  ref: RefObject<HTMLElement | null>,
  rowHeight: number,
  { buffer = 2, fallback, reserved = 0 }: { buffer?: number; fallback: number; reserved?: number },
): number {
  const [rows, setRows] = useState(fallback);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const available = Math.max(0, element.clientHeight - reserved);
      const next = Math.min(fallback, Math.ceil(available / rowHeight) + buffer);
      setRows((current) => (current === next ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref, rowHeight, buffer, fallback, reserved]);

  return rows;
}
