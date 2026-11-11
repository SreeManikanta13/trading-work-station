import { useMarketDataStore } from '../../market/store';
import type { ConnectionStatus } from '../../market/types';
import styles from './ConnectionIndicator.module.css';

const LABELS: Record<ConnectionStatus, string> = {
  idle: 'Idle',
  connecting: 'Connecting',
  open: 'Live',
  reconnecting: 'Reconnecting',
};

/** Status-bar indicator for the Binance market data WebSocket. */
export function ConnectionIndicator() {
  const { status, host, streamCount } = useMarketDataStore((s) => s.connection);
  const hostName = host ? new URL(host).hostname : null;
  return (
    <span className={styles.indicator} data-status={status} title={host ?? 'Not connected'}>
      <span className={styles.dot} aria-hidden="true" />
      <span>
        {LABELS[status]}
        {hostName && ` · ${hostName}`}
        {status === 'open' && ` · ${streamCount} stream${streamCount === 1 ? '' : 's'}`}
      </span>
    </span>
  );
}
