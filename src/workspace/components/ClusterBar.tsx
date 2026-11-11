import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { DropdownMenu } from '../../components/DropdownMenu/DropdownMenu';
import { RenameInput } from '../../components/RenameInput/RenameInput';
import { SymbolSelect } from '../../components/SymbolSelect/SymbolSelect';
import { PANEL_COMPONENTS } from '../../panels/registry';
import { PANEL_META } from '../grid';
import { panelsInCluster } from '../model';
import { PANEL_TYPES, type Cluster, type Workspace } from '../schema';
import { useWorkspaceStore } from '../store';
import styles from './ClusterBar.module.css';

interface ClusterBarProps {
  workspace: Workspace;
  /** Screen that newly added panels are placed on (the one shown in this window). */
  screenId: string;
}

export function ClusterBar({ workspace, screenId }: ClusterBarProps) {
  const createCluster = useWorkspaceStore((s) => s.createCluster);
  const [renamingId, setRenamingId] = useState<string | null>(null);

  return (
    <div className={styles.bar} role="toolbar" aria-label="Clusters">
      <span className={styles.label}>Clusters</span>
      {workspace.clusters.map((cluster) => (
        <ClusterChip
          key={cluster.id}
          cluster={cluster}
          panelCount={panelsInCluster(workspace, cluster.id).length}
          screenId={screenId}
          renaming={renamingId === cluster.id}
          onRenamingChange={(renaming) => {
            setRenamingId(renaming ? cluster.id : null);
          }}
        />
      ))}
      <button
        type="button"
        className={styles.newButton}
        onClick={() => {
          setRenamingId(createCluster());
        }}
      >
        <Plus size={13} aria-hidden="true" />
        New cluster
      </button>
    </div>
  );
}

interface ClusterChipProps {
  cluster: Cluster;
  panelCount: number;
  screenId: string;
  renaming: boolean;
  onRenamingChange: (renaming: boolean) => void;
}

function ClusterChip({ cluster, panelCount, screenId, renaming, onRenamingChange }: ClusterChipProps) {
  const renameCluster = useWorkspaceStore((s) => s.renameCluster);
  const setClusterSymbol = useWorkspaceStore((s) => s.setClusterSymbol);
  const addPanel = useWorkspaceStore((s) => s.addPanel);

  return (
    <div className={styles.chip} style={{ borderLeftColor: cluster.color }} data-testid={`cluster-${cluster.id}`}>
      {renaming ? (
        <RenameInput
          label="Cluster name"
          initialValue={cluster.name}
          className={styles.renameInput}
          onCommit={(name) => {
            renameCluster(cluster.id, name);
            onRenamingChange(false);
          }}
          onCancel={() => {
            onRenamingChange(false);
          }}
        />
      ) : (
        <span
          className={styles.name}
          title="Double-click to rename"
          onDoubleClick={() => {
            onRenamingChange(true);
          }}
        >
          {cluster.name}
        </span>
      )}
      <SymbolSelect
        value={cluster.symbol}
        label={`${cluster.name} symbol`}
        onChange={(symbol) => {
          setClusterSymbol(cluster.id, symbol);
        }}
      />
      <span className={styles.count} title={`${panelCount} panel${panelCount === 1 ? '' : 's'} linked`}>
        {panelCount}
      </span>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`Rename ${cluster.name}`}
        title="Rename cluster"
        onClick={() => {
          onRenamingChange(true);
        }}
      >
        <Pencil size={12} />
      </button>
      <DropdownMenu
        label={`Add panel to ${cluster.name}`}
        trigger={<Plus size={13} />}
        triggerClassName={styles.iconButton}
        sections={[
          {
            heading: `Add to ${cluster.name}`,
            items: PANEL_TYPES.map((type) => {
              const Icon = PANEL_COMPONENTS[type].icon;
              return {
                label: PANEL_META[type].label,
                icon: <Icon size={13} />,
                onSelect: () => {
                  addPanel(type, cluster.id, screenId);
                },
              };
            }),
          },
        ]}
      />
    </div>
  );
}
