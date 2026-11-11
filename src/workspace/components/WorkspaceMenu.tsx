import { useRef, useState, type ChangeEvent } from 'react';
import { Copy, Download, EllipsisVertical, FilePlus, Pencil, RotateCcw, Trash, Upload } from 'lucide-react';
import { DropdownMenu } from '../../components/DropdownMenu/DropdownMenu';
import { RenameInput } from '../../components/RenameInput/RenameInput';
import { selectActiveWorkspace, useWorkspaceStore } from '../store';
import { MAX_IMPORT_BYTES, downloadWorkspace, parseWorkspaceFile } from '../transfer';
import styles from './WorkspaceMenu.module.css';

/** Workspace switcher plus create / rename / duplicate / import / export / delete actions. */
export function WorkspaceMenu() {
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const active = useWorkspaceStore(selectActiveWorkspace);
  const actions = useWorkspaceStore.getState;
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow importing the same file again
    if (!file) return;
    // Validated before use: size first (without reading the file), then JSON + schema + references.
    if (file.size > MAX_IMPORT_BYTES) {
      setError('The file is too large to be a workspace file.');
      return;
    }
    const result = parseWorkspaceFile(await file.text());
    if (result.ok) {
      actions().importWorkspace(result.workspace);
      setError(null);
    } else {
      setError(result.error);
    }
  };

  return (
    <div className={styles.root}>
      {renaming ? (
        <RenameInput
          label="Workspace name"
          initialValue={active.name}
          onCommit={(name) => {
            actions().renameWorkspace(active.id, name);
            setRenaming(false);
          }}
          onCancel={() => {
            setRenaming(false);
          }}
        />
      ) : (
        <select
          className={styles.select}
          aria-label="Workspace"
          value={active.id}
          onChange={(event) => {
            setError(null);
            actions().switchWorkspace(event.target.value);
          }}
          onDoubleClick={() => {
            setRenaming(true);
          }}
        >
          {workspaces.map((ws) => (
            <option key={ws.id} value={ws.id}>
              {ws.name}
            </option>
          ))}
        </select>
      )}

      <DropdownMenu
        label="Workspace actions"
        trigger={<EllipsisVertical size={14} />}
        sections={[
          {
            items: [
              {
                label: 'New workspace',
                icon: <FilePlus size={13} />,
                onSelect: () => {
                  actions().createWorkspace();
                  setRenaming(true);
                },
              },
              {
                label: 'Rename',
                icon: <Pencil size={13} />,
                onSelect: () => {
                  setRenaming(true);
                },
              },
              {
                label: 'Duplicate',
                icon: <Copy size={13} />,
                onSelect: () => {
                  actions().duplicateWorkspace(active.id);
                },
              },
            ],
          },
          {
            items: [
              {
                label: 'Export as JSON',
                icon: <Download size={13} />,
                onSelect: () => {
                  downloadWorkspace(active);
                },
              },
              {
                label: 'Import from JSON…',
                icon: <Upload size={13} />,
                onSelect: () => fileInputRef.current?.click(),
              },
            ],
          },
          {
            items: [
              {
                label: 'Delete workspace',
                icon: <Trash size={13} />,
                danger: true,
                disabled: workspaces.length <= 1,
                onSelect: () => {
                  if (window.confirm(`Delete workspace "${active.name}"?`)) actions().deleteWorkspace(active.id);
                },
              },
              {
                label: 'Restore default workspaces',
                icon: <RotateCcw size={13} />,
                onSelect: () => {
                  if (window.confirm('Replace all workspaces with the defaults? Your changes will be lost.')) {
                    actions().resetToDefaults();
                  }
                },
              },
            ],
          },
        ]}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className={styles.fileInput}
        data-testid="workspace-import-input"
        onChange={(event) => void onImportFile(event)}
      />

      {error && (
        <span className={styles.error} role="alert">
          {error}
          <button
            type="button"
            className={styles.dismiss}
            aria-label="Dismiss"
            onClick={() => {
              setError(null);
            }}
          >
            ×
          </button>
        </span>
      )}
    </div>
  );
}
