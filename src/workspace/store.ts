import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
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

export const CORRUPT_BACKUP_KEY = `${STORAGE_KEY}:unreadable-backup`;

/**
 * Validates persisted state and repairs layouts. Invalid data is replaced by the current
 * (default) state, but a copy is kept under CORRUPT_BACKUP_KEY so it is not silently lost.
 */
function mergePersisted(persisted: unknown, current: WorkspaceStore): WorkspaceStore {
  const result = PersistedSchema.safeParse(persisted);
  if (!result.success) {
    if (persisted !== undefined && persisted !== null) backupUnreadable(JSON.stringify(persisted));
    return current;
  }
  const workspaces = result.data.workspaces.map(model.repairLayouts);
  const { activeWorkspaceId } = result.data;
  const activeExists = workspaces.some((ws) => ws.id === activeWorkspaceId);
  return { ...current, workspaces, activeWorkspaceId: activeExists ? activeWorkspaceId : (workspaces[0]?.id ?? '') };
}

/*
 * Cross-window safety: every window persists the whole workspace collection, so a window must
 * never write back a stale copy. Each mutation therefore starts from the latest persisted state
 * (which another window may have written moments ago and whose `storage` event may not have been
 * processed yet), applies the change and persists the result. Our own writes are remembered so
 * reading the latest state only costs a parse when another window actually wrote.
 */
let lastSeenRaw: string | null = null;
let lastSeenData: WorkspaceData | null = null;
/**
 * Set while this window has changes that could not be saved (e.g. storage quota exceeded): the
 * stored value at the time of the failed write. While storage still holds exactly that value it is
 * older than this window's state and must not be used as the base for the next change; as soon
 * as another window writes something newer, that newer value is used again.
 */
let unsavedOver: { raw: string | null } | null = null;

/** Keeps a copy of saved data that could not be read, so it is never silently overwritten. */
function backupUnreadable(raw: string): void {
  try {
    if (localStorage.getItem(CORRUPT_BACKUP_KEY) !== raw) localStorage.setItem(CORRUPT_BACKUP_KEY, raw);
  } catch {
    // Storage unavailable or full: nothing more we can do.
  }
  console.warn('Saved workspaces could not be read; using defaults. A copy was kept in localStorage.');
}

function rememberWrite(raw: string, data: WorkspaceData): void {
  lastSeenRaw = raw;
  lastSeenData = data;
}

/** Latest valid persisted data, or null if there is none (or it is invalid). */
function readLatestPersisted(): WorkspaceData | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === unsavedOver?.raw) return null; // older than our unsaved changes
  if (raw === null) return null;
  if (raw === lastSeenRaw) return lastSeenData;
  let parsed: WorkspaceData | null = null;
  try {
    const result = PersistedSchema.safeParse((JSON.parse(raw) as { state?: unknown }).state);
    if (result.success) {
      const workspaces = result.data.workspaces.map(model.repairLayouts);
      const { activeWorkspaceId } = result.data;
      parsed = {
        workspaces,
        activeWorkspaceId: workspaces.some((ws) => ws.id === activeWorkspaceId) ? activeWorkspaceId : (workspaces[0]?.id ?? ''),
      };
    }
  } catch {
    parsed = null;
  }
  if (parsed === null) backupUnreadable(raw);
  lastSeenRaw = raw;
  lastSeenData = parsed;
  return parsed;
}

const workspaceStorage: PersistStorage<WorkspaceData> = {
  getItem: (name) => {
    let raw: string | null;
    try {
      raw = localStorage.getItem(name);
    } catch {
      return null;
    }
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as StorageValue<WorkspaceData>;
    } catch {
      // Not even valid JSON: keep the original text before anything can overwrite it.
      backupUnreadable(raw);
      return null;
    }
  },
  setItem: (name, value) => {
    const raw = JSON.stringify(value);
    try {
      localStorage.setItem(name, raw);
      rememberWrite(raw, value.state);
      unsavedOver = null;
    } catch (error) {
      // Quota exceeded or storage disabled: keep working in memory rather than breaking the UI,
      // and remember which stored value is now older than this window's state.
      let current: string | null;
      try {
        current = localStorage.getItem(name);
      } catch {
        current = null;
      }
      unsavedOver = { raw: current };
      console.error('Could not save workspaces to localStorage', error);
    }
  },
  removeItem: (name) => {
    localStorage.removeItem(name);
  },
};

export const useWorkspaceStore = create<WorkspaceStore>()(
  persist(
    (set) => {
      /** Applies `fn` to the latest workspace data (this window's or another window's newer write). */
      const mutate = (fn: (data: WorkspaceData) => WorkspaceData) => {
        set((state) => {
          const current: WorkspaceData = { workspaces: state.workspaces, activeWorkspaceId: state.activeWorkspaceId };
          const base = readLatestPersisted() ?? current;
          const next = fn(base);
          if (next.workspaces === state.workspaces && next.activeWorkspaceId === state.activeWorkspaceId) return state;
          return next;
        });
      };

      const updateActive = (fn: (ws: Workspace) => Workspace) => {
        mutate((data) => {
          const index = data.workspaces.findIndex((ws) => ws.id === data.activeWorkspaceId);
          const current = data.workspaces[index];
          if (!current) return data;
          const next = fn(current);
          if (next === current) return data;
          const workspaces = [...data.workspaces];
          workspaces[index] = next;
          return { ...data, workspaces };
        });
      };

      /**
       * Adds the workspace built from the latest data (null: nothing to add) and makes it active.
       * Returns the new workspace id, or null.
       */
      const addAndActivate = (build: (data: WorkspaceData, takenNames: string[]) => Workspace | null): string | null => {
        let id: string | null = null;
        mutate((data) => {
          const ws = build(data, data.workspaces.map((w) => w.name));
          if (!ws) return data;
          id = ws.id;
          return { workspaces: [...data.workspaces, ws], activeWorkspaceId: ws.id };
        });
        return id;
      };

      return {
        ...initialWorkspaceData(),

        switchWorkspace: (workspaceId) => {
          mutate((data) =>
            data.workspaces.some((ws) => ws.id === workspaceId) ? { ...data, activeWorkspaceId: workspaceId } : data,
          );
        },
        createWorkspace: (name) =>
          addAndActivate((_, taken) => model.createWorkspace(model.uniqueName(name ?? 'New Workspace', taken))) ?? '',
        renameWorkspace: (workspaceId, name) => {
          mutate((data) => ({
            ...data,
            workspaces: data.workspaces.map((ws) => (ws.id === workspaceId ? model.renameWorkspace(ws, name) : ws)),
          }));
        },
        duplicateWorkspace: (workspaceId) =>
          addAndActivate((data, taken) => {
            const source = data.workspaces.find((ws) => ws.id === workspaceId);
            return source ? model.cloneWithNewIds(source, model.uniqueName(`${source.name} copy`, taken)) : null;
          }),
        deleteWorkspace: (workspaceId) => {
          mutate((data) => {
            if (data.workspaces.length <= 1) return data;
            const index = data.workspaces.findIndex((ws) => ws.id === workspaceId);
            if (index === -1) return data;
            const workspaces = data.workspaces.filter((ws) => ws.id !== workspaceId);
            const activeWorkspaceId =
              data.activeWorkspaceId === workspaceId
                ? (workspaces[Math.min(index, workspaces.length - 1)]?.id ?? '')
                : data.activeWorkspaceId;
            return { workspaces, activeWorkspaceId };
          });
        },
        importWorkspace: (workspace) =>
          addAndActivate((_, taken) =>
            model.repairLayouts(model.cloneWithNewIds(workspace, model.uniqueName(workspace.name, taken))),
          ) ?? '',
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
      storage: workspaceStorage,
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
