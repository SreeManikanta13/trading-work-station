import type { DataStatus, DataState } from '../../market/dataStatus';
import styles from './DataStatusBadge.module.css';

const LABELS: Record<DataState, string> = {
  live: 'Live',
  loading: 'Loading',
  syncing: 'Syncing',
  reconnecting: 'Reconnecting',
  stale: 'Stale',
  invalid: 'Invalid',
  error: 'Error',
};

export function DataStatusBadge({ status }: { status: DataStatus }) {
  return (
    <span
      className={styles.badge}
      data-state={status.state}
      title={status.detail}
      role="status"
      aria-label={`Data status: ${LABELS[status.state]}. ${status.detail}`}
    >
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.label}>{LABELS[status.state]}</span>
    </span>
  );
}
