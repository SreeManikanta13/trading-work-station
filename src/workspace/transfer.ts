/** Workspace export/import as JSON files. */
import { z } from 'zod';
import { WorkspaceSchema, type Workspace } from './schema';

const FILE_FORMAT = 'market-workstation.workspace';
const FILE_VERSION = 1;

const ExportFileSchema = z.object({
  format: z.literal(FILE_FORMAT),
  version: z.literal(FILE_VERSION),
  workspace: WorkspaceSchema,
});

export function serializeWorkspace(workspace: Workspace): string {
  return JSON.stringify(
    { format: FILE_FORMAT, version: FILE_VERSION, exportedAt: new Date().toISOString(), workspace },
    null,
    2,
  );
}

type ParseResult = { ok: true; workspace: Workspace } | { ok: false; error: string };

/** Workspace files are a few KB; anything far larger is not a workspace file. */
export const MAX_IMPORT_BYTES = 1_000_000;

export function parseWorkspaceFile(text: string): ParseResult {
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'The file is too large to be a workspace file.' };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  const result = ExportFileSchema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` (at ${issue.path.join('.')})` : '';
    return { ok: false, error: `Not a valid workspace file: ${issue?.message ?? 'unknown error'}${where}.` };
  }
  return { ok: true, workspace: result.data.workspace };
}

export function workspaceFileName(workspace: Workspace): string {
  const slug = workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `workspace-${slug || 'export'}.json`;
}

export function downloadWorkspace(workspace: Workspace): void {
  const blob = new Blob([serializeWorkspace(workspace)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = workspaceFileName(workspace);
  link.click();
  URL.revokeObjectURL(url);
}
