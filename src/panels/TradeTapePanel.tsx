import { useMemo } from 'react';
import { getRecentTrades } from '../market/mockMarket';
import { formatDecimal, formatTime } from '../market/format';
import { useMarketTime } from '../market/useMarketTime';
import type { PanelProps } from './types';
import table from './table.module.css';

const TRADE_LIMIT = 50;

export function TradeTapePanel({ symbol }: PanelProps) {
  const now = useMarketTime();
  const trades = useMemo(() => getRecentTrades(symbol, now, TRADE_LIMIT), [symbol, now]);

  return (
    <table className={table.table} aria-label={`${symbol} trades`}>
      <thead>
        <tr>
          <th>Time</th>
          <th>Price</th>
          <th>Quantity</th>
          <th>Side</th>
        </tr>
      </thead>
      <tbody>
        {trades.map((trade) => {
          const sideClass = trade.side === 'buy' ? table.up : table.down;
          return (
            <tr key={trade.id}>
              <td className={`${table.num} ${table.muted}`}>{formatTime(trade.time)}</td>
              <td className={`${table.num} ${sideClass}`}>{formatDecimal(trade.price)}</td>
              <td className={table.num}>{formatDecimal(trade.quantity)}</td>
              <td className={sideClass}>{trade.side === 'buy' ? 'Buy' : 'Sell'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
