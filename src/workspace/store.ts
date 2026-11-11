import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { z } from 'zod';
import { createDefaultWorkspaces } from './defaults';
import * as model from './model';
import { WorkspaceSchema, type Breakpoint, type LayoutItem, type PanelType, type Workspace } from './schema';

export const STORAGE_KEY = 'market-workstation:workspaces';

interface WorkspaceData {
  workspaces: Workspace[];
  activeWorkspaceId: string;
}

interface WorkspaceActions {
  switchWorkspace: (workspaceId: string) => void;
  /** Creates a workspace, makes it active and returns its id. */
  createWorkspace: (name?: string) => string;
  renameWorkspace: (workspaceId: string, name: string) => void;
  /** Duplicates a workspace, makes the copy active and returns its id. */
  duplicateWorkspace: (workspaceId: string) => string | null;
  deleteWorkspace: (workspaceId: string) => void;
  /** Adds an imported workspace with fresh ids, makes it active and returns its id. */
  importWorkspace: (workspace: Workspace) => string;
  resetToDefaults: () => void;

  // The following act on the active workspace.
  createCluster: (name?: string) => string;
  renameCluster: (clusterId: string, name: string) => void;
  setClusterSymbol: (clusterId: string, symbol: string) => void;
  addPanel: (type: PanelType, clusterId: string, screenId: string) => void;
  removePanel: (panelId: string) => void;
  assignPanelToCluster: (panelId: string, clusterId: string) => void;
  movePanelToScreen: (panelId: string, screenId: string) => void;
  addScreen: () => void;
  renameScreen: (screenId: string, name: string) => void;
  updateScreenLayouts: (screenId: string, layouts: Partial<Record<Breakpoint, readonly LayoutItem[]>>) => void;
}

export type WorkspaceStore = WorkspaceData & WorkspaceActions;

export function initialWorkspaceData(): WorkspaceData {
  const workspaces = createDefaultWorkspaces();
  return { workspaces, activeWorkspaceId: workspaces[0]?.id ?? '' };
}

const PersistedSchema = z.object({
  workspaces: z.array(WorkspaceSchema).min(1),
  activeWorkspaceId: z.string(),
});

/** Validates persisted state; anything invalid is discarded in favour of the current (default) state. */
function mergePersisted(persisted: unknown, current: WorkspaceStore): WorkspaceStore {
  const result = PersistedSchema.safeParse(persisted);
  if (!result.success) return current;
  const { workspaces, activeWorkspaceId } = result.data;
  const activeExists = workspaces.some((ws) => ws.id === activeWorkspaceId);
  return { ...current, workspaces, activeWorkspaceId: activeExists ? activeWorkspaceId : (workspaces[0]?.id ?? '') };
}

export const useWorkspaceStore = create<WorkspaceStore>()(
  persist(
    (set, get) => {
      const updateActive = (fn: (ws: Workspace) => Workspace) => {
        set((state) => {
          const index = state.workspaces.findIndex((ws) => ws.id === state.activeWorkspaceId);
          const current = state.workspaces[index];
          if (!current) return state;
          const next = fn(current);
          if (next === current) return state;
          const workspaces = [...state.workspaces];
          workspaces[index] = next;
          return { workspaces };
        });
      };
      const addAndActivate = (ws: Workspace) => {
        set((state) => ({ workspaces: [...state.workspaces, ws], activeWorkspaceId: ws.id }));
        return ws.id;
      };
      const takenNames = () => get().workspaces.map((ws) => ws.name);

      return {
        ...initialWorkspaceData(),

        switchWorkspace: (workspaceId) => {
          if (get().workspaces.some((ws) => ws.id === workspaceId)) set({ activeWorkspaceId: workspaceId });
        },
        createWorkspace: (name) =>
          addAndActivate(model.createWorkspace(model.uniqueName(name ?? 'New Workspace', takenNames()))),
        renameWorkspace: (workspaceId, name) => {
          set((state) => ({
            workspaces: state.workspaces.map((ws) => (ws.id === workspaceId ? model.renameWorkspace(ws, name) : ws)),
          }));
        },
        duplicateWorkspace: (workspaceId) => {
          const source = get().workspaces.find((ws) => ws.id === workspaceId);
          if (!source) return null;
          return addAndActivate(model.cloneWithNewIds(source, model.uniqueName(`${source.name} copy`, takenNames())));
        },
        deleteWorkspace: (workspaceId) => {
          set((state) => {
            if (state.workspaces.length <= 1) return state;
            const index = state.workspaces.findIndex((ws) => ws.id === workspaceId);
            if (index === -1) return state;
            const workspaces = state.workspaces.filter((ws) => ws.id !== workspaceId);
            const activeWorkspaceId =
              state.activeWorkspaceId === workspaceId
                ? (workspaces[Math.min(index, workspaces.length - 1)]?.id ?? '')
                : state.activeWorkspaceId;
            return { workspaces, activeWorkspaceId };
          });
        },
        importWorkspace: (workspace) =>
          addAndActivate(model.cloneWithNewIds(workspace, model.uniqueName(workspace.name, takenNames()))),
        resetToDefaults: () => {
          set(initialWorkspaceData());
        },

        createCluster: (name) => {
          let id = '';
          updateActive((ws) => {
            const result = model.addCluster(ws, name);
            id = result.cluster.id;
            return result.workspace;
          });
          return id;
        },
        renameCluster: (clusterId, name) => {
          updateActive((ws) => model.renameCluster(ws, clusterId, name));
        },
        setClusterSymbol: (clusterId, symbol) => {
          updateActive((ws) => model.setClusterSymbol(ws, clusterId, symbol));
        },
        addPanel: (type, clusterId, screenId) => {
          updateActive((ws) => model.addPanel(ws, type, clusterId, screenId));
        },
        removePanel: (panelId) => {
          updateActive((ws) => model.removePanel(ws, panelId));
        },
        assignPanelToCluster: (panelId, clusterId) => {
          updateActive((ws) => model.assignPanelToCluster(ws, panelId, clusterId));
        },
        movePanelToScreen: (panelId, screenId) => {
          updateActive((ws) => model.movePanelToScreen(ws, panelId, screenId));
        },
        addScreen: () => {
          updateActive(model.addScreen);
        },
        renameScreen: (screenId, name) => {
          updateActive((ws) => model.renameScreen(ws, screenId, name));
        },
        updateScreenLayouts: (screenId, layouts) => {
          updateActive((ws) => model.applyScreenLayouts(ws, screenId, layouts));
        },
      };
    },
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): WorkspaceData => ({
        workspaces: state.workspaces,
        activeWorkspaceId: state.activeWorkspaceId,
      }),
      merge: mergePersisted,
    },
  ),
);

export function selectActiveWorkspace(state: WorkspaceStore): Workspace {
  const active = state.workspaces.find((ws) => ws.id === state.activeWorkspaceId) ?? state.workspaces[0];
  if (!active) throw new Error('No workspaces available');
  return active;
}

/**
 * Keeps this window in step with other windows of the app (e.g. a second monitor).
 * The `storage` event fires in every *other* window when localStorage changes, so
 * re-reading the persisted state propagates cluster symbols, layouts and workspace switches.
 */
export function startCrossWindowSync(): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) void useWorkspaceStore.persist.rehydrate();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
  };
}
