/**
 * Pure functions for workspace, cluster and panel operations.
 * Each returns a new Workspace and never mutates its input.
 */
import { DEFAULT_SYMBOL, SYMBOLS } from '../market/symbols';
import { createId } from './ids';
import { BREAKPOINTS, type Breakpoint, type Cluster, type GridLayouts, type LayoutItem, type Panel, type PanelType, type Workspace } from './schema';
import { GRID_COLS, PANEL_META, bottomOf, deriveLayouts, toLayoutItem } from './grid';

export const CLUSTER_COLORS = ['#2563eb', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f', '#9333ea', '#475569'] as const;

function cleanName(name: string): string | null {
  const trimmed = name.trim().slice(0, MAX_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

/** Names are limited to this many characters by the schema. */
export const MAX_NAME_LENGTH = 60;

/**
 * Returns `base`, or `base (2)`, `base (3)`… if the name is taken. The base is shortened as needed
 * so the result, including the counter, never exceeds MAX_NAME_LENGTH.
 */
export function uniqueName(base: string, taken: readonly string[]): string {
  const clean = base.trim().slice(0, MAX_NAME_LENGTH).trimEnd() || 'Untitled';
  if (!taken.includes(clean)) return clean;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = `${clean.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`;
    if (!taken.includes(candidate)) return candidate;
  }
}

function nextClusterColor(clusters: readonly Cluster[]): string {
  const used = new Set(clusters.map((c) => c.color));
  return CLUSTER_COLORS.find((color) => !used.has(color)) ?? CLUSTER_COLORS[clusters.length % CLUSTER_COLORS.length] ?? '#2563eb';
}

export function getCluster(ws: Workspace, clusterId: string): Cluster | undefined {
  return ws.clusters.find((c) => c.id === clusterId);
}

export function panelsInCluster(ws: Workspace, clusterId: string): Panel[] {
  return ws.panels.filter((p) => p.clusterId === clusterId);
}

export function panelsOnScreen(ws: Workspace, screenId: string): Panel[] {
  return ws.panels.filter((p) => p.screenId === screenId);
}

// ---------------------------------------------------------------- workspaces

/** A new workspace with one screen, one cluster and the four standard panels. */
export function createWorkspace(name: string, symbol: string = DEFAULT_SYMBOL): Workspace {
  const screenId = createId('scr');
  const clusterId = createId('cl');
  const panel = (type: PanelType): Panel => ({ id: createId('p'), type, clusterId, screenId });
  const [watchlist, chart, book, trades] = [panel('watchlist'), panel('chart'), panel('orderBook'), panel('trades')];
  return {
    id: createId('ws'),
    name: cleanName(name) ?? 'Workspace',
    screens: [{ id: screenId, name: 'Screen 1' }],
    clusters: [{ id: clusterId, name: 'Cluster A', symbol, color: CLUSTER_COLORS[0] }],
    panels: [watchlist, chart, book, trades],
    layouts: deriveLayouts([
      { i: watchlist.id, x: 0, y: 0, w: 5, h: 32 },
      { i: chart.id, x: 5, y: 0, w: 14, h: 32 },
      { i: book.id, x: 19, y: 0, w: 5, h: 19 },
      { i: trades.id, x: 19, y: 19, w: 5, h: 13 },
    ]),
  };
}

export function renameWorkspace(ws: Workspace, name: string): Workspace {
  const clean = cleanName(name);
  return clean ? { ...ws, name: clean } : ws;
}

/**
 * Deep copy with fresh ids for the workspace, screens, clusters and panels.
 * References and layout items are remapped so the copy is fully independent.
 */
export function cloneWithNewIds(ws: Workspace, name: string = ws.name): Workspace {
  const screenIds = new Map(ws.screens.map((s) => [s.id, createId('scr')]));
  const clusterIds = new Map(ws.clusters.map((c) => [c.id, createId('cl')]));
  const panelIds = new Map(ws.panels.map((p) => [p.id, createId('p')]));
  const remap = (map: Map<string, string>, oldId: string) => map.get(oldId) ?? oldId;
  const remapLayout = (items: LayoutItem[]) =>
    items.filter((item) => panelIds.has(item.i)).map((item) => ({ ...item, i: remap(panelIds, item.i) }));

  return {
    id: createId('ws'),
    name: cleanName(name) ?? ws.name,
    screens: ws.screens.map((s) => ({ ...s, id: remap(screenIds, s.id) })),
    clusters: ws.clusters.map((c) => ({ ...c, id: remap(clusterIds, c.id) })),
    panels: ws.panels.map((p) => ({
      ...p,
      id: remap(panelIds, p.id),
      clusterId: remap(clusterIds, p.clusterId),
      screenId: remap(screenIds, p.screenId),
    })),
    layouts: { lg: remapLayout(ws.layouts.lg), md: remapLayout(ws.layouts.md), sm: remapLayout(ws.layouts.sm) },
  };
}

// ------------------------------------------------------------------ clusters

export function addCluster(ws: Workspace, name?: string): { workspace: Workspace; cluster: Cluster } {
  const letter = String.fromCharCode(65 + (ws.clusters.length % 26));
  const usedSymbols = new Set(ws.clusters.map((c) => c.symbol));
  const cluster: Cluster = {
    id: createId('cl'),
    name: uniqueName((name && cleanName(name)) ?? `Cluster ${letter}`, ws.clusters.map((c) => c.name)),
    symbol: SYMBOLS.find((s) => !usedSymbols.has(s.symbol))?.symbol ?? DEFAULT_SYMBOL,
    color: nextClusterColor(ws.clusters),
  };
  return { workspace: { ...ws, clusters: [...ws.clusters, cluster] }, cluster };
}

function updateCluster(ws: Workspace, clusterId: string, patch: Partial<Omit<Cluster, 'id'>>): Workspace {
  if (!getCluster(ws, clusterId)) return ws;
  return { ...ws, clusters: ws.clusters.map((c) => (c.id === clusterId ? { ...c, ...patch } : c)) };
}

export function renameCluster(ws: Workspace, clusterId: string, name: string): Workspace {
  const clean = cleanName(name);
  return clean ? updateCluster(ws, clusterId, { name: clean }) : ws;
}

/** Changes the symbol for one cluster; every panel in that cluster follows it. */
export function setClusterSymbol(ws: Workspace, clusterId: string, symbol: string): Workspace {
  return updateCluster(ws, clusterId, { symbol });
}

// -------------------------------------------------------------------- panels

/** Size of a new panel at a breakpoint, given its default `lg` size. */
function sizeAt(type: PanelType, bp: Breakpoint): { w: number; h: number } {
  const { w, h } = PANEL_META[type].defaultSize;
  const cols = GRID_COLS[bp];
  return { w: Math.max(1, Math.min(cols, Math.round((w * cols) / GRID_COLS.lg))), h };
}

/** Layouts with the panel removed from every breakpoint and re-added at the bottom of the given screen. */
function placeAtBottom(ws: Workspace, panelId: string, type: PanelType, screenId: string): GridLayouts {
  const screenPanelIds = new Set(panelsOnScreen(ws, screenId).map((p) => p.id));
  screenPanelIds.delete(panelId);
  const result = { ...ws.layouts };
  for (const bp of BREAKPOINTS) {
    const items = ws.layouts[bp].filter((item) => item.i !== panelId);
    const y = bottomOf(items.filter((item) => screenPanelIds.has(item.i)));
    result[bp] = [...items, { i: panelId, x: 0, y, ...sizeAt(type, bp) }];
  }
  return result;
}

export function addPanel(ws: Workspace, type: PanelType, clusterId: string, screenId: string): Workspace {
  if (!getCluster(ws, clusterId) || !ws.screens.some((s) => s.id === screenId)) return ws;
  const panel: Panel = { id: createId('p'), type, clusterId, screenId };
  const withPanel = { ...ws, panels: [...ws.panels, panel] };
  return { ...withPanel, layouts: placeAtBottom(withPanel, panel.id, type, screenId) };
}

export function removePanel(ws: Workspace, panelId: string): Workspace {
  const keep = (items: LayoutItem[]) => items.filter((item) => item.i !== panelId);
  return {
    ...ws,
    panels: ws.panels.filter((p) => p.id !== panelId),
    layouts: { lg: keep(ws.layouts.lg), md: keep(ws.layouts.md), sm: keep(ws.layouts.sm) },
  };
}

export function assignPanelToCluster(ws: Workspace, panelId: string, clusterId: string): Workspace {
  if (!getCluster(ws, clusterId)) return ws;
  return { ...ws, panels: ws.panels.map((p) => (p.id === panelId ? { ...p, clusterId } : p)) };
}

export function movePanelToScreen(ws: Workspace, panelId: string, screenId: string): Workspace {
  const panel = ws.panels.find((p) => p.id === panelId);
  if (!panel || panel.screenId === screenId || !ws.screens.some((s) => s.id === screenId)) return ws;
  const moved = { ...ws, panels: ws.panels.map((p) => (p.id === panelId ? { ...p, screenId } : p)) };
  return { ...moved, layouts: placeAtBottom(moved, panelId, panel.type, screenId) };
}

// ------------------------------------------------------------------- screens

export function addScreen(ws: Workspace): Workspace {
  const name = uniqueName(`Screen ${ws.screens.length + 1}`, ws.screens.map((s) => s.name));
  return { ...ws, screens: [...ws.screens, { id: createId('scr'), name }] };
}

export function renameScreen(ws: Workspace, screenId: string, name: string): Workspace {
  const clean = cleanName(name);
  if (!clean) return ws;
  return { ...ws, screens: ws.screens.map((s) => (s.id === screenId ? { ...s, name: clean } : s)) };
}

// -------------------------------------------------------------------- layout

/**
 * Applies layouts reported by one screen's grid. Only items for panels on that screen are
 * replaced, so a window showing one screen never overwrites the layout of another, and items
 * missing from the report are kept rather than dropped.
 * Returns the same object when nothing changed, which avoids needless writes and re-renders.
 */
export function applyScreenLayouts(
  ws: Workspace,
  screenId: string,
  layouts: Partial<Record<Breakpoint, readonly LayoutItem[]>>,
): Workspace {
  const ids = new Set(panelsOnScreen(ws, screenId).map((p) => p.id));
  let changed = false;
  const next = { ...ws.layouts };
  for (const bp of BREAKPOINTS) {
    const reported = new Map(
      (layouts[bp] ?? []).filter((item) => ids.has(item.i)).map((item) => [item.i, toLayoutItem(item)]),
    );
    if (reported.size === 0) continue;
    const current = ws.layouts[bp];
    const existing = new Set(current.map((item) => item.i));
    const merged = [
      ...current.map((item) => reported.get(item.i) ?? item),
      ...[...reported.values()].filter((item) => !existing.has(item.i)),
    ];
    if (JSON.stringify(merged) !== JSON.stringify(current)) {
      next[bp] = merged;
      changed = true;
    }
  }
  return changed ? { ...ws, layouts: next } : ws;
}

// --------------------------------------------------------------- restoration

/**
 * Makes restored or imported layouts consistent with the panels: layout items without a panel
 * are dropped, and panels missing from a breakpoint's layout are placed at the bottom of their
 * screen with their default size (instead of react-grid-layout's 1×1 fallback).
 * Returns the same object when nothing needed repairing.
 */
export function repairLayouts(ws: Workspace): Workspace {
  const panelIds = new Set(ws.panels.map((p) => p.id));
  let changed = false;
  const layouts = { ...ws.layouts };
  for (const bp of BREAKPOINTS) {
    let items = ws.layouts[bp].filter((item) => panelIds.has(item.i));
    if (items.length !== ws.layouts[bp].length) changed = true;
    const present = new Set(items.map((item) => item.i));
    for (const panel of ws.panels) {
      if (present.has(panel.id)) continue;
      const onScreen = new Set(panelsOnScreen(ws, panel.screenId).map((p) => p.id));
      items = [...items, { i: panel.id, x: 0, y: bottomOf(items.filter((item) => onScreen.has(item.i))), ...sizeAt(panel.type, bp) }];
      changed = true;
    }
    layouts[bp] = items;
  }
  return changed ? { ...ws, layouts } : ws;
}
