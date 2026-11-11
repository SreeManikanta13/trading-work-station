import { CORRUPT_BACKUP_KEY, STORAGE_KEY, initialWorkspaceData, selectActiveWorkspace, startCrossWindowSync, useWorkspaceStore } from './store';
import { parseWorkspaceFile, serializeWorkspace } from './transfer';

const store = () => useWorkspaceStore.getState();
const active = () => selectActiveWorkspace(store());

beforeEach(() => {
  localStorage.clear();
  useWorkspaceStore.setState(initialWorkspaceData());
});

describe('workspace store', () => {
  it('starts with the default workspaces and Asia Open active', () => {
    expect(store().workspaces.map((w) => w.name)).toEqual(['Asia Open', 'Quiet Afternoon', 'News Event']);
    expect(active().name).toBe('Asia Open');
  });

  it('creates a workspace with a unique name and makes it active', () => {
    const id = store().createWorkspace('Asia Open');
    expect(store().activeWorkspaceId).toBe(id);
    expect(active().name).toBe('Asia Open (2)');
  });

  it('renames a workspace', () => {
    store().renameWorkspace(active().id, 'Tokyo Open');
    expect(active().name).toBe('Tokyo Open');
  });

  it('switches workspaces and ignores unknown ids', () => {
    store().switchWorkspace('quiet-afternoon');
    expect(active().name).toBe('Quiet Afternoon');
    store().switchWorkspace('does-not-exist');
    expect(active().name).toBe('Quiet Afternoon');
  });

  it('duplicates a workspace into an independent copy', () => {
    const copyId = store().duplicateWorkspace('asia-open');
    expect(active().id).toBe(copyId);
    expect(active().name).toBe('Asia Open copy');

    const clusterId = active().clusters[0]?.id ?? '';
    store().setClusterSymbol(clusterId, 'DOTUSDT');
    const original = store().workspaces.find((w) => w.id === 'asia-open');
    expect(original?.clusters[0]?.symbol).toBe('BTCUSDT');
    expect(active().clusters[0]?.symbol).toBe('DOTUSDT');
  });

  it('deletes a workspace, activating a neighbour, but never the last one', () => {
    store().deleteWorkspace('asia-open');
    expect(store().workspaces).toHaveLength(2);
    expect(active().name).toBe('Quiet Afternoon');
    store().deleteWorkspace('quiet-afternoon');
    store().deleteWorkspace('news-event');
    expect(store().workspaces).toHaveLength(1);
  });

  it('changing a cluster symbol updates only that cluster', () => {
    const [majors, exchange, alts] = active().clusters;
    store().setClusterSymbol(majors?.id ?? '', 'ETHUSDT');
    const clusters = active().clusters;
    expect(clusters.map((c) => c.symbol)).toEqual(['ETHUSDT', exchange?.symbol, alts?.symbol]);
    // Other workspaces are untouched too.
    expect(store().workspaces.find((w) => w.id === 'news-event')?.clusters[0]?.symbol).toBe('BTCUSDT');
  });

  it('creates and renames clusters and adds panels to them in the active workspace', () => {
    const clusterId = store().createCluster();
    store().renameCluster(clusterId, 'Scalp');
    store().addPanel('trades', clusterId, active().screens[0]?.id ?? '');
    const cluster = active().clusters.find((c) => c.id === clusterId);
    expect(cluster?.name).toBe('Scalp');
    expect(active().panels.filter((p) => p.clusterId === clusterId).map((p) => p.type)).toEqual(['trades']);
  });

  it('imports a workspace with fresh ids and a unique name', () => {
    const parsed = parseWorkspaceFile(serializeWorkspace(active()));
    if (!parsed.ok) throw new Error(parsed.error);
    const id = store().importWorkspace(parsed.workspace);
    expect(id).not.toBe('asia-open');
    expect(active().name).toBe('Asia Open (2)');
    expect(active().panels).toHaveLength(parsed.workspace.panels.length);
  });
});

describe('persistence', () => {
  it('saves to localStorage and restores after a reload', async () => {
    store().createWorkspace('Night Shift');
    store().setClusterSymbol(active().clusters[0]?.id ?? '', 'LINKUSDT');
    expect(localStorage.getItem(STORAGE_KEY)).toContain('Night Shift');

    // Simulate a fresh page load: reset in-memory state (which also persists), restore what
    // was saved before the "reload", then rehydrate from storage.
    const saved = localStorage.getItem(STORAGE_KEY) ?? '';
    useWorkspaceStore.setState(initialWorkspaceData());
    expect(active().name).toBe('Asia Open');
    localStorage.setItem(STORAGE_KEY, saved);
    await useWorkspaceStore.persist.rehydrate();

    expect(active().name).toBe('Night Shift');
    expect(active().clusters[0]?.symbol).toBe('LINKUSDT');
  });

  it('falls back to the defaults when stored data is invalid', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { workspaces: [{ id: 1 }] }, version: 1 }));
    await useWorkspaceStore.persist.rehydrate();
    expect(store().workspaces.map((w) => w.name)).toEqual(['Asia Open', 'Quiet Afternoon', 'News Event']);
  });

  it('applies changes made in another window', () => {
    const stop = startCrossWindowSync();
    // Another window changes a cluster symbol and writes the state to localStorage.
    const otherWindowState = structuredClone(initialWorkspaceData());
    const cluster = otherWindowState.workspaces[0]?.clusters[0];
    if (cluster) cluster.symbol = 'ADAUSDT';
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: otherWindowState, version: 1 }));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));

    expect(active().clusters[0]?.symbol).toBe('ADAUSDT');
    stop();
  });
});

describe('concurrent edits in two windows', () => {
  it('applies a change on top of another window\'s newer write instead of overwriting it', () => {
    // Another window renames a cluster in Asia Open and persists, but this window has not
    // processed the storage event yet.
    const otherWindow = structuredClone(initialWorkspaceData());
    const asia = otherWindow.workspaces.find((ws) => ws.id === 'asia-open');
    const majors = asia?.clusters[0];
    if (majors) majors.name = 'Renamed elsewhere';
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: otherWindow, version: 1 }));
    expect(active().clusters[0]?.name).toBe('Majors'); // this window is stale

    // This window edits a different cluster.
    store().setClusterSymbol(active().clusters[1]?.id ?? '', 'ETHUSDT');

    expect(active().clusters[0]?.name).toBe('Renamed elsewhere'); // other window's edit kept
    expect(active().clusters[1]?.symbol).toBe('ETHUSDT'); // this edit applied
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { state: { workspaces: { clusters: { name: string }[] }[] } };
    expect(persisted.state.workspaces[0]?.clusters[0]?.name).toBe('Renamed elsewhere');
  });

  it('ignores invalid data written by another window', () => {
    localStorage.setItem(STORAGE_KEY, '{"state":{"workspaces":"broken"}}');
    store().renameWorkspace('asia-open', 'Tokyo');
    expect(active().name).toBe('Tokyo');
  });
});

describe('restoration safety', () => {
  it('keeps a copy of unreadable saved data instead of silently discarding it', async () => {
    const corrupt = { state: { workspaces: [{ id: 'x' }], activeWorkspaceId: 'x' }, version: 1 };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(corrupt));
    await useWorkspaceStore.persist.rehydrate();
    expect(store().workspaces.map((w) => w.name)).toEqual(['Asia Open', 'Quiet Afternoon', 'News Event']);
    expect(JSON.parse(localStorage.getItem(CORRUPT_BACKUP_KEY) ?? 'null')).toEqual(corrupt.state);
  });

  it('repairs layouts of restored workspaces', async () => {
    const data = structuredClone(initialWorkspaceData());
    const asia = data.workspaces[0];
    if (asia) asia.layouts.lg = asia.layouts.lg.slice(1); // one panel lost its lg layout item
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: data, version: 1 }));
    await useWorkspaceStore.persist.rehydrate();
    expect(active().layouts.lg).toHaveLength(active().panels.length);
  });

  it('keeps working when localStorage refuses writes', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    expect(() => {
      store().renameWorkspace('asia-open', 'Still works');
    }).not.toThrow();
    expect(active().name).toBe('Still works');
    expect(error).toHaveBeenCalled();
  });
});

describe('restoration safety — review fixes', () => {
  it('backs up saved text that is not even valid JSON before it can be overwritten', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.setItem(STORAGE_KEY, '{"state": {"workspaces": [ truncated');
    await useWorkspaceStore.persist.rehydrate();
    expect(localStorage.getItem(CORRUPT_BACKUP_KEY)).toBe('{"state": {"workspaces": [ truncated');
    expect(active().name).toBe('Asia Open');
    store().renameWorkspace('asia-open', 'After corruption'); // overwrites the main key…
    expect(localStorage.getItem(CORRUPT_BACKUP_KEY)).toBe('{"state": {"workspaces": [ truncated'); // …backup kept
  });

  it('keeps unsaved edits across consecutive failed saves', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const realSetItem = Storage.prototype.setItem.bind(localStorage);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === STORAGE_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      realSetItem(key, value);
    });

    store().renameWorkspace('asia-open', 'Renamed while full');
    const id = store().createWorkspace('Created while full');
    store().setClusterSymbol(active().clusters[0]?.id ?? '', 'XRPUSDT');

    expect(store().workspaces.find((w) => w.id === 'asia-open')?.name).toBe('Renamed while full');
    expect(store().workspaces.some((w) => w.id === id)).toBe(true);
    expect(active().id).toBe(id);
    expect(active().clusters[0]?.symbol).toBe('XRPUSDT');
  });

  it('still uses a newer write from another window while this window cannot save', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const realSetItem = Storage.prototype.setItem.bind(localStorage);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
      if (key === STORAGE_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      realSetItem(key, value);
    });
    store().renameWorkspace('asia-open', 'Unsaved here');

    // Another window (with storage space) saves a newer state.
    const other = structuredClone(initialWorkspaceData());
    const quiet = other.workspaces.find((w) => w.id === 'quiet-afternoon');
    if (quiet) quiet.name = 'Saved elsewhere';
    realSetItem(STORAGE_KEY, JSON.stringify({ state: other, version: 1 }));

    store().renameWorkspace('news-event', 'Next edit here');
    expect(store().workspaces.find((w) => w.id === 'quiet-afternoon')?.name).toBe('Saved elsewhere');
    expect(store().workspaces.find((w) => w.id === 'news-event')?.name).toBe('Next edit here');
  });
});
