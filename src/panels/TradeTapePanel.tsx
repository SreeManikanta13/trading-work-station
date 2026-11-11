import { PanelMessage } from '../components/PanelMessage/PanelMessage';
import { formatFixed, formatTime } from '../market/format';
import { usePrecision, useTradeTape } from '../market/hooks';
import type { PanelProps } from './types';
import table from './table.module.css';
import styles from './TradeTapePanel.module.css';

/** Trades rendered; the feed retains more (bounded) for backfill and deduplication. */
const DISPLAYED_TRADES = 60;

export function TradeTapePanel({ symbol }: PanelProps) {
  const tape = useTradeTape(symbol);
  const { priceDecimals, quantityDecimals } = usePrecision(symbol);

  if (!tape || tape.trades.length === 0) {
    return tape?.status === 'error' ? (
      <PanelMessage tone="error" title="Trades unavailable" detail="Retrying…" />
    ) : (
      <PanelMessage title="Loading trades…" />
    );
  }

  return (
    <table className={`${table.table} ${tape.status === 'stale' ? styles.stale : ''}`} aria-label={`${symbol} trades`}>
      <thead>
        <tr>
          <th>Time</th>
          <th>Price</th>
          <th>Quantity</th>
          <th>Side</th>
        </tr>
      </thead>
      <tbody>
        {tape.trades.slice(0, DISPLAYED_TRADES).map((trade) => {
          const sideClass = trade.side === 'buy' ? table.up : table.down;
          return (
            <tr key={trade.id}>
              <td className={`${table.num} ${table.muted}`}>{formatTime(trade.time)}</td>
              <td className={`${table.num} ${sideClass}`}>{formatFixed(trade.price, priceDecimals)}</td>
              <td className={table.num}>{formatFixed(trade.quantity, quantityDecimals)}</td>
              <td className={sideClass}>{trade.side === 'buy' ? 'Buy' : 'Sell'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
