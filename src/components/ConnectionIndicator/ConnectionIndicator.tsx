import { CONNECT_FAILURES_BEFORE_ERROR } from '../../market/dataStatus';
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
  const failing = status === 'connecting' && attempt >= CONNECT_FAILURES_BEFORE_ERROR;
  return (
    <span className={styles.indicator} data-status={failing ? 'failing' : status} title={host ?? 'Not connected'}>
      <span className={styles.dot} aria-hidden="true" />
      <span>
        {failing ? `Can't reach ${hostName ?? 'the stream'} — retrying` : LABELS[status]}
        {(status === 'reconnecting' || status === 'connecting') && attempt > 1 && ` (attempt ${attempt})`}
        {hostName && !failing && ` · ${hostName}`}
        {status === 'open' && ` · ${streamCount} stream${streamCount === 1 ? '' : 's'}`}
        {status === 'open' && delayMs >= 1000 && (
          <span className={styles.delayed}> · delayed {(delayMs / 1000).toFixed(1)}s</span>
        )}
      </span>
    </span>
  );
}
