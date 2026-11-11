import { createDefaultWorkspaces } from './defaults';
import { BREAKPOINTS, WorkspaceSchema, type LayoutItem, type Workspace } from './schema';
import {
  addCluster,
  addPanel,
  addScreen,
  applyScreenLayouts,
  assignPanelToCluster,
  cloneWithNewIds,
  createWorkspace,
  movePanelToScreen,
  panelsInCluster,
  removePanel,
  renameCluster,
  repairLayouts,
  setClusterSymbol,
  uniqueName,
} from './model';

function firstCluster(ws: Workspace) {
  const cluster = ws.clusters[0];
  if (!cluster) throw new Error('expected a cluster');
  return cluster;
}

function firstScreenId(ws: Workspace): string {
  const screen = ws.screens[0];
  if (!screen) throw new Error('expected a screen');
  return screen.id;
}

function overlaps(a: LayoutItem, b: LayoutItem): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Workspace with two clusters (A: BTCUSDT with 4 panels, B with one chart). */
function twoClusterWorkspace() {
  const base = createWorkspace('Test', 'BTCUSDT');
  const { workspace, cluster: clusterB } = addCluster(base);
  const withChart = addPanel(workspace, 'chart', clusterB.id, firstScreenId(workspace));
  return { ws: withChart, clusterA: firstCluster(base), clusterB };
}

describe('createWorkspace', () => {
  it('creates a valid workspace with one cluster linking the four standard panels', () => {
    const ws = createWorkspace('Desk');
    expect(WorkspaceSchema.safeParse(ws).success).toBe(true);
    expect(ws.screens).toHaveLength(1);
    expect(ws.clusters).toHaveLength(1);
    expect(ws.panels.map((p) => p.type).sort()).toEqual(['chart', 'orderBook', 'trades', 'watchlist']);
    expect(panelsInCluster(ws, firstCluster(ws).id)).toHaveLength(4);
    for (const bp of BREAKPOINTS) {
      expect(ws.layouts[bp].map((item) => item.i).sort()).toEqual(ws.panels.map((p) => p.id).sort());
    }
  });
});

describe('clusters', () => {
  it('adds clusters with unique names, distinct colours and an unused symbol', () => {
    const ws = createWorkspace('Desk', 'BTCUSDT');
    const { workspace, cluster } = addCluster(ws);
    expect(workspace.clusters).toHaveLength(2);
    expect(cluster.name).toBe('Cluster B');
    expect(cluster.color).not.toBe(firstCluster(ws).color);
    expect(cluster.symbol).not.toBe('BTCUSDT');
    expect(addCluster(workspace, 'Cluster B').cluster.name).toBe('Cluster B (2)');
  });

  it('renames a cluster, trimming whitespace and ignoring blank names', () => {
    const ws = createWorkspace('Desk');
    const id = firstCluster(ws).id;
    expect(firstCluster(renameCluster(ws, id, '  Majors  ')).name).toBe('Majors');
    expect(renameCluster(ws, id, '   ')).toBe(ws);
  });

  it('changing one cluster symbol does not affect another cluster', () => {
    const { ws, clusterA, clusterB } = twoClusterWorkspace();
    const next = setClusterSymbol(ws, clusterA.id, 'SOLUSDT');
    expect(next.clusters.find((c) => c.id === clusterA.id)?.symbol).toBe('SOLUSDT');
    expect(next.clusters.find((c) => c.id === clusterB.id)?.symbol).toBe(clusterB.symbol);
    expect(ws.clusters.find((c) => c.id === clusterA.id)?.symbol).toBe('BTCUSDT'); // input not mutated
  });
});

describe('panels', () => {
  it('adds a panel to a cluster, placed below the existing panels on that screen', () => {
    const ws = createWorkspace('Desk');
    const clusterId = firstCluster(ws).id;
    const next = addPanel(ws, 'orderBook', clusterId, firstScreenId(ws));
    const added = next.panels[next.panels.length - 1];
    expect(next.panels).toHaveLength(5);
    expect(added).toMatchObject({ type: 'orderBook', clusterId });
    for (const bp of BREAKPOINTS) {
      const item = next.layouts[bp].find((i) => i.i === added?.id);
      const bottom = Math.max(...ws.layouts[bp].map((i) => i.y + i.h));
      expect(item?.y).toBe(bottom);
    }
  });

  it('ignores panels for unknown clusters or screens', () => {
    const ws = createWorkspace('Desk');
    expect(addPanel(ws, 'chart', 'missing', firstScreenId(ws))).toBe(ws);
    expect(addPanel(ws, 'chart', firstCluster(ws).id, 'missing')).toBe(ws);
  });

  it('removes a panel and its layout entries', () => {
    const ws = createWorkspace('Desk');
    const panelId = ws.panels[0]?.id ?? '';
    const next = removePanel(ws, panelId);
    expect(next.panels.some((p) => p.id === panelId)).toBe(false);
    for (const bp of BREAKPOINTS) expect(next.layouts[bp].some((i) => i.i === panelId)).toBe(false);
  });

  it('moves a panel to another cluster', () => {
    const { ws, clusterA, clusterB } = twoClusterWorkspace();
    const panelId = panelsInCluster(ws, clusterA.id)[0]?.id ?? '';
    const next = assignPanelToCluster(ws, panelId, clusterB.id);
    expect(panelsInCluster(next, clusterA.id)).toHaveLength(3);
    expect(panelsInCluster(next, clusterB.id)).toHaveLength(2);
  });

  it('moves a panel to another screen', () => {
    const ws = addScreen(createWorkspace('Desk'));
    const target = ws.screens[1]?.id ?? '';
    const panelId = ws.panels[0]?.id ?? '';
    const next = movePanelToScreen(ws, panelId, target);
    expect(next.panels.find((p) => p.id === panelId)?.screenId).toBe(target);
    // First panel on an empty screen starts at the top.
    expect(next.layouts.lg.find((i) => i.i === panelId)?.y).toBe(0);
  });
});

describe('cloneWithNewIds (duplicate / import)', () => {
  it('creates an independent copy with fresh ids and remapped references', () => {
    const [original] = createDefaultWorkspaces();
    if (!original) throw new Error('missing default');
    const copy = cloneWithNewIds(original, 'Copy');

    expect(WorkspaceSchema.safeParse(copy).success).toBe(true);
    expect(copy.name).toBe('Copy');
    expect(copy.id).not.toBe(original.id);
    const originalIds = new Set([
      ...original.screens.map((s) => s.id),
      ...original.clusters.map((c) => c.id),
      ...original.panels.map((p) => p.id),
    ]);
    [...copy.screens, ...copy.clusters, ...copy.panels].forEach((item) => {
      expect(originalIds.has(item.id)).toBe(false);
    });
    expect(copy.layouts.lg.map((i) => i.i).sort()).toEqual(copy.panels.map((p) => p.id).sort());

    const changed = setClusterSymbol(copy, firstCluster(copy).id, 'DOTUSDT');
    expect(firstCluster(changed).symbol).toBe('DOTUSDT');
    expect(firstCluster(original).symbol).not.toBe('DOTUSDT');
  });
});

describe('applyScreenLayouts', () => {
  it('only updates panels on the given screen and returns the same object when unchanged', () => {
    const ws = createDefaultWorkspaces().find((w) => w.id === 'news-event');
    if (!ws) throw new Error('missing default');
    const [screen1, screen2] = ws.screens;
    const screen1Ids = new Set(ws.panels.filter((p) => p.screenId === screen1?.id).map((p) => p.id));
    const screen1Items = ws.layouts.lg.filter((i) => screen1Ids.has(i.i));

    expect(applyScreenLayouts(ws, screen1?.id ?? '', { lg: screen1Items })).toBe(ws);

    // A grid on screen 2 reporting stale items for screen 1 panels must not overwrite them.
    const moved = screen1Items.map((i) => ({ ...i, y: i.y + 5 }));
    expect(applyScreenLayouts(ws, screen2?.id ?? '', { lg: moved })).toBe(ws);

    const next = applyScreenLayouts(ws, screen1?.id ?? '', { lg: moved });
    expect(next.layouts.lg.filter((i) => screen1Ids.has(i.i))).toEqual(moved);
    expect(next.layouts.lg.filter((i) => !screen1Ids.has(i.i))).toEqual(
      ws.layouts.lg.filter((i) => !screen1Ids.has(i.i)),
    );
  });
});

describe('default workspaces', () => {
  it('include Asia Open, Quiet Afternoon and News Event, all valid', () => {
    const defaults = createDefaultWorkspaces();
    expect(defaults.map((w) => w.name)).toEqual(['Asia Open', 'Quiet Afternoon', 'News Event']);
    defaults.forEach((ws) => {
      expect(WorkspaceSchema.safeParse(ws).success).toBe(true);
    });
  });

  it('have no overlapping panels on any screen at any breakpoint', () => {
    for (const ws of createDefaultWorkspaces()) {
      for (const screen of ws.screens) {
        const ids = new Set(ws.panels.filter((p) => p.screenId === screen.id).map((p) => p.id));
        for (const bp of BREAKPOINTS) {
          const items = ws.layouts[bp].filter((i) => ids.has(i.i));
          items.forEach((a, i) => {
            items.slice(i + 1).forEach((b) => {
              expect(overlaps(a, b), `${ws.name}/${screen.name}/${bp}: ${a.i} overlaps ${b.i}`).toBe(false);
            });
          });
        }
      }
    }
  });
});

describe('uniqueName', () => {
  it('appends a counter when the name is taken', () => {
    expect(uniqueName('Desk', [])).toBe('Desk');
    expect(uniqueName('Desk', ['Desk', 'Desk (2)'])).toBe('Desk (3)');
  });
});

describe('uniqueName length limit', () => {
  it('never exceeds the 60-character limit, keeping the counter', () => {
    const long = 'x'.repeat(60);
    const second = uniqueName(long, [long]);
    expect(second).toHaveLength(60);
    expect(second.endsWith(' (2)')).toBe(true);
    const third = uniqueName(long, [long, second]);
    expect(third.endsWith(' (3)')).toBe(true);
    expect(uniqueName(`${long} copy`, []).length).toBeLessThanOrEqual(60);
  });

  it('keeps clusters valid when a long name is taken', () => {
    const ws = createWorkspace('Desk');
    const long = 'C'.repeat(60);
    const first = addCluster(ws, long).workspace;
    const { workspace, cluster } = addCluster(first, long);
    expect(cluster.name).toHaveLength(60);
    expect(cluster.name).not.toBe(long);
    expect(WorkspaceSchema.safeParse(workspace).success).toBe(true);
  });
});

describe('repairLayouts', () => {
  it('drops orphan layout items and places panels missing from a layout', () => {
    const ws = createWorkspace('Desk');
    const [first, second] = ws.panels;
    const broken: Workspace = {
      ...ws,
      layouts: {
        lg: [...ws.layouts.lg.filter((i) => i.i !== first?.id), { i: 'ghost', x: 0, y: 0, w: 2, h: 2 }],
        md: ws.layouts.md,
        sm: ws.layouts.sm.filter((i) => i.i !== second?.id),
      },
    };
    const repaired = repairLayouts(broken);
    for (const bp of BREAKPOINTS) {
      expect(repaired.layouts[bp].map((i) => i.i).sort()).toEqual(ws.panels.map((p) => p.id).sort());
    }
    const placed = repaired.layouts.lg.find((i) => i.i === first?.id);
    expect(placed?.w).toBeGreaterThan(1); // default size, not a 1×1 fallback
    expect(repairLayouts(repaired)).toBe(repaired); // nothing left to repair
  });
});
