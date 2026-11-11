import { createDefaultWorkspaces } from './defaults';
import { parseWorkspaceFile, serializeWorkspace, workspaceFileName } from './transfer';

const workspace = createDefaultWorkspaces()[2];
if (!workspace) throw new Error('missing default');

describe('workspace export / import', () => {
  it('round-trips a workspace through JSON', () => {
    const result = parseWorkspaceFile(serializeWorkspace(workspace));
    expect(result).toEqual({ ok: true, workspace });
  });

  it('rejects text that is not JSON', () => {
    expect(parseWorkspaceFile('not json')).toEqual({ ok: false, error: 'The file is not valid JSON.' });
  });

  it('rejects JSON that is not a workspace file', () => {
    const result = parseWorkspaceFile(JSON.stringify({ hello: 'world' }));
    expect(result.ok).toBe(false);
  });

  it('rejects panels that reference a cluster that does not exist', () => {
    const file = JSON.parse(serializeWorkspace(workspace)) as { workspace: { panels: { clusterId: string }[] } };
    const panel = file.workspace.panels[0];
    if (panel) panel.clusterId = 'missing';
    const result = parseWorkspaceFile(JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Unknown cluster');
  });

  it('builds a safe file name', () => {
    expect(workspaceFileName({ ...workspace, name: 'News / Event!' })).toBe('workspace-news-event.json');
  });
});

describe('import validation of ids and symbols', () => {
  interface File { workspace: { panels: { id: string }[]; clusters: { symbol: string }[] } }

  it('rejects duplicate panel ids', () => {
    const file = JSON.parse(serializeWorkspace(workspace)) as File;
    const [first, second] = file.workspace.panels;
    if (first && second) second.id = first.id;
    const result = parseWorkspaceFile(JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Duplicate id');
  });

  it('accepts other Binance symbols but rejects malformed ones', () => {
    const file = JSON.parse(serializeWorkspace(workspace)) as File;
    const cluster = file.workspace.clusters[0];
    if (cluster) cluster.symbol = 'LTCUSDT';
    expect(parseWorkspaceFile(JSON.stringify(file)).ok).toBe(true);
    if (cluster) cluster.symbol = 'ltc usdt';
    expect(parseWorkspaceFile(JSON.stringify(file)).ok).toBe(false);
  });
});

describe('import size limit', () => {
  it('rejects text larger than a workspace file could be, before parsing', () => {
    const huge = `{"padding":"${'x'.repeat(1_000_001)}"}`;
    expect(parseWorkspaceFile(huge)).toEqual({ ok: false, error: 'The file is too large to be a workspace file.' });
  });
});
