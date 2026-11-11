import type { ReactNode } from 'react';
import { Check, EllipsisVertical, GripVertical, Monitor, Trash, type LucideIcon } from 'lucide-react';
import { DropdownMenu, type MenuSection } from '../components/DropdownMenu/DropdownMenu';
import { SymbolSelect } from '../components/SymbolSelect/SymbolSelect';
import type { Cluster, Screen } from '../workspace/schema';
import styles from './PanelFrame.module.css';

/** Global class used by react-grid-layout as the drag handle. */
export const PANEL_DRAG_HANDLE = 'panel-drag-handle';

interface PanelFrameProps {
  title: string;
  icon: LucideIcon;
  cluster: Cluster;
  clusters: Cluster[];
  screens: Screen[];
  screenId: string;
  onSymbolChange: (symbol: string) => void;
  onClusterChange: (clusterId: string) => void;
  onMoveToScreen: (screenId: string) => void;
  onRemove: () => void;
  /** Data-status badge shown next to the title. */
  status?: ReactNode;
  children: ReactNode;
}

export function PanelFrame({
  title,
  icon: Icon,
  cluster,
  clusters,
  screens,
  screenId,
  onSymbolChange,
  onClusterChange,
  onMoveToScreen,
  onRemove,
  status,
  children,
}: PanelFrameProps) {
  const otherScreens = screens.filter((screen) => screen.id !== screenId);
  const menuSections: MenuSection[] = [
    {
      heading: 'Cluster',
      items: clusters.map((c) => ({
        label: c.name,
        icon: c.id === cluster.id ? <Check size={13} /> : <span className={styles.menuDot} style={{ background: c.color }} />,
        disabled: c.id === cluster.id,
        onSelect: () => {
          onClusterChange(c.id);
        },
      })),
    },
    ...(otherScreens.length > 0
      ? [
          {
            heading: 'Move to screen',
            items: otherScreens.map((screen) => ({
              label: screen.name,
              icon: <Monitor size={13} />,
              onSelect: () => {
                onMoveToScreen(screen.id);
              },
            })),
          },
        ]
      : []),
    { items: [{ label: 'Remove panel', icon: <Trash size={13} />, danger: true, onSelect: onRemove }] },
  ];

  return (
    <section
      className={styles.frame}
      style={{ borderTopColor: cluster.color }}
      aria-label={`${title} – ${cluster.name}`}
      data-cluster-id={cluster.id}
    >
      <header className={styles.header}>
        <div className={`${styles.handle} ${PANEL_DRAG_HANDLE}`} title="Drag to move">
          <GripVertical size={12} className={styles.grip} aria-hidden="true" />
          <Icon size={13} aria-hidden="true" />
          <span className={styles.title}>{title}</span>
        </div>
        {status}
        <SymbolSelect compact value={cluster.symbol} onChange={onSymbolChange} label={`${title} symbol`} />
        <span className={styles.cluster} title={`Cluster: ${cluster.name}`}>
          <span className={styles.clusterDot} style={{ background: cluster.color }} aria-hidden="true" />
          <span className={styles.clusterName}>{cluster.name}</span>
        </span>
        <DropdownMenu
          label={`${title} options`}
          trigger={<EllipsisVertical size={14} />}
          triggerClassName={styles.menuButton}
          sections={menuSections}
          align="right"
        />
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  );
}
