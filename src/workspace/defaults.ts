import { deriveLayouts } from './grid';
import { CLUSTER_COLORS } from './model';
import type { Cluster, LayoutItem, Panel, PanelType, Workspace } from './schema';

/** [panel type, cluster index, screen index, x, y, w, h] in `lg` grid units (24 columns). */
type PanelSpec = [PanelType, number, number, number, number, number, number];

interface WorkspaceSpec {
  id: string;
  name: string;
  screens: string[];
  clusters: [name: string, symbol: string][];
  panels: PanelSpec[];
}

function build(spec: WorkspaceSpec): Workspace {
  const screens = spec.screens.map((name, i) => ({ id: `${spec.id}-scr${i + 1}`, name }));
  const clusters: Cluster[] = spec.clusters.map(([name, symbol], i) => ({
    id: `${spec.id}-cl${i + 1}`,
    name,
    symbol,
    color: CLUSTER_COLORS[i % CLUSTER_COLORS.length] ?? '#2563eb',
  }));
  const panels: Panel[] = [];
  const lg: LayoutItem[] = [];
  spec.panels.forEach(([type, cluster, screen, x, y, w, h], i) => {
    const id = `${spec.id}-p${i + 1}`;
    panels.push({ id, type, clusterId: clusters[cluster]?.id ?? '', screenId: screens[screen]?.id ?? '' });
    lg.push({ i: id, x, y, w, h });
  });
  // Derive per screen so each screen's single-column stacking starts at the top.
  const layouts = { lg: [] as LayoutItem[], md: [] as LayoutItem[], sm: [] as LayoutItem[] };
  for (const screen of screens) {
    const ids = new Set(panels.filter((p) => p.screenId === screen.id).map((p) => p.id));
    const derived = deriveLayouts(lg.filter((item) => ids.has(item.i)));
    layouts.lg.push(...derived.lg);
    layouts.md.push(...derived.md);
    layouts.sm.push(...derived.sm);
  }
  return { id: spec.id, name: spec.name, screens, clusters, panels, layouts };
}

/** Three linked clusters on one screen for the busy Asia session open. */
const asiaOpen = build({
  id: 'asia-open',
  name: 'Asia Open',
  screens: ['Main'],
  clusters: [
    ['Majors', 'BTCUSDT'],
    ['Exchange', 'BNBUSDT'],
    ['Alts', 'SOLUSDT'],
  ],
  panels: [
    ['watchlist', 0, 0, 0, 0, 5, 32],
    ['chart', 0, 0, 5, 0, 11, 18],
    ['orderBook', 0, 0, 16, 0, 4, 18],
    ['trades', 0, 0, 20, 0, 4, 18],
    ['chart', 1, 0, 5, 18, 7, 14],
    ['orderBook', 1, 0, 12, 18, 4, 14],
    ['chart', 2, 0, 16, 18, 8, 14],
  ],
});

/** A calm single-cluster layout focused on one large chart. */
const quietAfternoon = build({
  id: 'quiet-afternoon',
  name: 'Quiet Afternoon',
  screens: ['Main'],
  clusters: [['Focus', 'ETHUSDT']],
  panels: [
    ['watchlist', 0, 0, 0, 0, 5, 32],
    ['chart', 0, 0, 5, 0, 14, 32],
    ['orderBook', 0, 0, 19, 0, 5, 19],
    ['trades', 0, 0, 19, 19, 5, 13],
  ],
});

/** Two screens: a primary market on screen 1, the correlated market and a hedge on screen 2. */
const newsEvent = build({
  id: 'news-event',
  name: 'News Event',
  screens: ['Primary', 'Secondary'],
  clusters: [
    ['Primary', 'BTCUSDT'],
    ['Correlated', 'ETHUSDT'],
    ['Hedge', 'SOLUSDT'],
  ],
  panels: [
    ['chart', 0, 0, 0, 0, 13, 21],
    ['orderBook', 0, 0, 13, 0, 5, 21],
    ['trades', 0, 0, 18, 0, 6, 32],
    ['watchlist', 0, 0, 0, 21, 18, 11],
    ['chart', 1, 1, 0, 0, 13, 21],
    ['orderBook', 1, 1, 13, 0, 5, 21],
    ['trades', 1, 1, 18, 0, 6, 21],
    ['chart', 2, 1, 0, 21, 18, 11],
    ['orderBook', 2, 1, 18, 21, 6, 11],
  ],
});

export function createDefaultWorkspaces(): Workspace[] {
  return structuredClone([asiaOpen, quietAfternoon, newsEvent]);
}
