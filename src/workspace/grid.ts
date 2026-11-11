import type { Breakpoint, GridLayouts, LayoutItem, PanelType } from './schema';

/** Minimum container width (px) for each breakpoint. */
export const GRID_BREAKPOINTS: Record<Breakpoint, number> = { lg: 1280, md: 760, sm: 0 };
/** Column count for each breakpoint. Default layouts are authored for `lg`. */
export const GRID_COLS: Record<Breakpoint, number> = { lg: 24, md: 12, sm: 1 };
export const GRID_ROW_HEIGHT = 20;
export const GRID_MARGIN = [6, 6] as const;

export interface PanelMeta {
  label: string;
  /** Default size in `lg` grid units. */
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
}

export const PANEL_META: Record<PanelType, PanelMeta> = {
  watchlist: { label: 'Watchlist', defaultSize: { w: 6, h: 16 }, minSize: { w: 3, h: 6 } },
  orderBook: { label: 'Order Book', defaultSize: { w: 5, h: 20 }, minSize: { w: 3, h: 8 } },
  trades: { label: 'Trade Tape', defaultSize: { w: 5, h: 16 }, minSize: { w: 3, h: 6 } },
  chart: { label: 'Chart', defaultSize: { w: 12, h: 20 }, minSize: { w: 4, h: 8 } },
};

/**
 * Scales an `lg` layout item to another column count. Both edges are scaled (rather than x and
 * width separately) so panels that touched in the `lg` layout still touch and never overlap.
 */
function scaleItem(item: LayoutItem, cols: number): LayoutItem {
  const ratio = cols / GRID_COLS.lg;
  const left = Math.min(cols - 1, Math.round(item.x * ratio));
  const right = Math.min(cols, Math.round((item.x + item.w) * ratio));
  return { ...item, x: left, w: Math.max(1, right - left) };
}

/** Single-column layout: items stacked top-to-bottom in reading order. */
function stackItems(items: LayoutItem[]): LayoutItem[] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  let y = 0;
  return sorted.map((item) => {
    const stacked = { ...item, x: 0, y, w: 1 };
    y += item.h;
    return stacked;
  });
}

/** Builds layouts for every breakpoint from an `lg` layout. */
export function deriveLayouts(lg: LayoutItem[]): GridLayouts {
  return { lg, md: lg.map((item) => scaleItem(item, GRID_COLS.md)), sm: stackItems(lg) };
}

export function bottomOf(items: LayoutItem[]): number {
  return items.reduce((max, item) => Math.max(max, item.y + item.h), 0);
}

/** Strips any extra properties react-grid-layout adds, keeping only what we persist. */
export function toLayoutItem(item: LayoutItem): LayoutItem {
  return { i: item.i, x: item.x, y: item.y, w: item.w, h: item.h };
}
