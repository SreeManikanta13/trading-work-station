import { useMemo } from 'react';
import { ResponsiveGridLayout, useContainerWidth, type Layout, type ResponsiveLayouts } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { PANEL_COMPONENTS } from '../../panels/registry';
import { PANEL_DRAG_HANDLE, PanelFrame } from '../../panels/PanelFrame';
import { BREAKPOINTS, type Panel, type Workspace } from '../schema';
import { GRID_BREAKPOINTS, GRID_COLS, GRID_MARGIN, GRID_ROW_HEIGHT, PANEL_META } from '../grid';
import { getCluster, panelsOnScreen } from '../model';
import { useWorkspaceStore } from '../store';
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
              <GridPanel workspace={workspace} panel={panel} screenId={screenId} />
            </div>
          ))}
        </ResponsiveGridLayout>
      )}
    </div>
  );
}

interface GridPanelProps {
  workspace: Workspace;
  panel: Panel;
  screenId: string;
}

function GridPanel({ workspace, panel, screenId }: GridPanelProps) {
  const setClusterSymbol = useWorkspaceStore((s) => s.setClusterSymbol);
  const assignPanelToCluster = useWorkspaceStore((s) => s.assignPanelToCluster);
  const movePanelToScreen = useWorkspaceStore((s) => s.movePanelToScreen);
  const removePanel = useWorkspaceStore((s) => s.removePanel);

  const cluster = getCluster(workspace, panel.clusterId);
  if (!cluster) return null;
  const { component: Body, status: Status, icon } = PANEL_COMPONENTS[panel.type];
  const selectSymbol = (symbol: string) => {
    setClusterSymbol(cluster.id, symbol);
  };

  return (
    <PanelFrame
      title={PANEL_META[panel.type].label}
      icon={icon}
      cluster={cluster}
      clusters={workspace.clusters}
      screens={workspace.screens}
      screenId={screenId}
      onSymbolChange={selectSymbol}
      onClusterChange={(clusterId) => {
        assignPanelToCluster(panel.id, clusterId);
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
}
