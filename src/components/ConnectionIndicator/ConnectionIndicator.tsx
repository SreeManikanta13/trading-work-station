import { useMarketDataStore } from '../../market/store';
import type { ConnectionStatus } from '../../market/types';
import styles from './ConnectionIndicator.module.css';

const LABELS: Record<ConnectionStatus, string> = {
  idle: 'Idle',
  connecting: 'Connecting',
  open: 'Connected',
  reconnecting: 'Reconnecting',
};

/** Status-bar indicator for the Binance market data WebSocket. */
export function ConnectionIndicator() {
  const { status, host, streamCount, attempt } = useMarketDataStore((s) => s.connection);
  const delayMs = useMarketDataStore((s) => s.streamDelayMs);
  const hostName = host ? new URL(host).hostname : null;
  return (
    <span className={styles.indicator} data-status={status} title={host ?? 'Not connected'}>
      <span className={styles.dot} aria-hidden="true" />
      <span>
        {LABELS[status]}
        {status === 'reconnecting' && attempt > 1 && ` (attempt ${attempt})`}
        {hostName && ` · ${hostName}`}
        {status === 'open' && ` · ${streamCount} stream${streamCount === 1 ? '' : 's'}`}
        {status === 'open' && delayMs >= 1000 && (
          <span className={styles.delayed}> · delayed {(delayMs / 1000).toFixed(1)}s</span>
        )}
      </span>
    </span>
  );
}
