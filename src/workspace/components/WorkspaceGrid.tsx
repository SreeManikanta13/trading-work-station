import { memo, useCallback, useMemo } from 'react';
import { ResponsiveGridLayout, useContainerWidth, type Layout, type ResponsiveLayouts } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { PANEL_COMPONENTS } from '../../panels/registry';
import { PANEL_DRAG_HANDLE, PanelFrame } from '../../panels/PanelFrame';
import { BREAKPOINTS, type Cluster, type Panel, type Screen, type Workspace } from '../schema';
import { GRID_BREAKPOINTS, GRID_COLS, GRID_MARGIN, GRID_ROW_HEIGHT, PANEL_META } from '../grid';
import { getCluster, panelsOnScreen } from '../model';
import { useWorkspaceStore } from '../store';
import { countRender } from '../../renderCounter';
import styles from './WorkspaceGrid.module.css';

interface WorkspaceGridProps {
  workspace: Workspace;
  screenId: string;
}

/** The draggable, resizable panel grid for one screen of the active workspace. */
export function WorkspaceGrid({ workspace, screenId }: WorkspaceGridProps) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const updateScreenLayouts = useWorkspaceStore((s) => s.updateScreenLayouts);
  const panels = useMemo(() => panelsOnScreen(workspace, screenId), [workspace, screenId]);

  const layouts = useMemo(() => {
    const byId = new Map(panels.map((p) => [p.id, p]));
    const result: ResponsiveLayouts = {};
    for (const bp of BREAKPOINTS) {
      const cols = GRID_COLS[bp];
      result[bp] = workspace.layouts[bp].flatMap((item) => {
        const panel = byId.get(item.i);
        if (!panel) return [];
        const { minSize } = PANEL_META[panel.type];
        return [{ ...item, minW: Math.max(1, Math.ceil((minSize.w * cols) / GRID_COLS.lg)), minH: minSize.h }];
      });
    }
    return result;
  }, [workspace.layouts, panels]);

  return (
    <div ref={containerRef} className={styles.container}>
      {panels.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>This screen has no panels</p>
          <p>Use the + button on a cluster to add panels here.</p>
        </div>
      )}
      {mounted && panels.length > 0 && (
        <ResponsiveGridLayout
          width={width}
          layouts={layouts}
          breakpoints={GRID_BREAKPOINTS}
          cols={GRID_COLS}
          rowHeight={GRID_ROW_HEIGHT}
          margin={GRID_MARGIN}
          containerPadding={[0, 0]}
          dragConfig={{ handle: `.${PANEL_DRAG_HANDLE}` }}
          onLayoutChange={(_current: Layout, all: ResponsiveLayouts) => {
            updateScreenLayouts(screenId, all);
          }}
        >
          {panels.map((panel) => (
            <div key={panel.id}>
              <GridPanelSlot workspace={workspace} panel={panel} screenId={screenId} />
            </div>
          ))}
        </ResponsiveGridLayout>
      )}
    </div>
  );
}

/** Resolves the panel's cluster; the memoised GridPanel then only sees stable pieces. */
function GridPanelSlot({ workspace, panel, screenId }: { workspace: Workspace; panel: Panel; screenId: string }) {
  const cluster = getCluster(workspace, panel.clusterId);
  if (!cluster) return null;
  return (
    <GridPanel panel={panel} cluster={cluster} clusters={workspace.clusters} screens={workspace.screens} screenId={screenId} />
  );
}

interface GridPanelProps {
  panel: Panel;
  cluster: Cluster;
  clusters: Cluster[];
  screens: Screen[];
  screenId: string;
}

/**
 * `clusters` and `screens` are only used for this panel's menu (names, colours, ids). Editing
 * another cluster (e.g. its symbol) creates new arrays, so they are compared by the fields the
 * menu shows; otherwise every panel would re-render whenever any cluster changed.
 */
function samePanelProps(prev: GridPanelProps, next: GridPanelProps): boolean {
  return (
    prev.panel === next.panel &&
    prev.cluster === next.cluster &&
    prev.screenId === next.screenId &&
    prev.clusters.length === next.clusters.length &&
    prev.clusters.every((c, i) => {
      const n = next.clusters[i];
      return c.id === n?.id && c.name === n.name && c.color === n.color;
    }) &&
    prev.screens.length === next.screens.length &&
    prev.screens.every((s, i) => {
      const n = next.screens[i];
      return s.id === n?.id && s.name === n.name;
    })
  );
}

/**
 * Memoised and given only what it uses: a layout change (drag/resize) or an edit to another
 * cluster does not re-render this panel's frame or body.
 */
const GridPanel = memo(function GridPanel({ panel, cluster, clusters, screens, screenId }: GridPanelProps) {
  countRender(`GridPanel:${panel.id}`);
  const setClusterSymbol = useWorkspaceStore((s) => s.setClusterSymbol);
  const assignPanelToCluster = useWorkspaceStore((s) => s.assignPanelToCluster);
  const movePanelToScreen = useWorkspaceStore((s) => s.movePanelToScreen);
  const removePanel = useWorkspaceStore((s) => s.removePanel);
  const clusterId = cluster.id;
  const selectSymbol = useCallback(
    (symbol: string) => {
      setClusterSymbol(clusterId, symbol);
    },
    [setClusterSymbol, clusterId],
  );
  const { component: Body, status: Status, icon } = PANEL_COMPONENTS[panel.type];

  return (
    <PanelFrame
      title={PANEL_META[panel.type].label}
      icon={icon}
      cluster={cluster}
      clusters={clusters}
      screens={screens}
      screenId={screenId}
      onSymbolChange={selectSymbol}
      onClusterChange={(id) => {
        assignPanelToCluster(panel.id, id);
      }}
      onMoveToScreen={(targetScreenId) => {
        movePanelToScreen(panel.id, targetScreenId);
      }}
      onRemove={() => {
        removePanel(panel.id);
      }}
      status={<Status symbol={cluster.symbol} />}
    >
      <Body symbol={cluster.symbol} onSymbolSelect={selectSymbol} />
    </PanelFrame>
  );
}, samePanelProps);
