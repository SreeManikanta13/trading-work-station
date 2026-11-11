import { useMemo } from 'react';
import { getTicker } from '../market/mockMarket';
import { SYMBOLS } from '../market/symbols';
import { formatCompact, formatDecimal, formatPercent } from '../market/format';
import { useMarketTime } from '../market/useMarketTime';
import type { PanelProps } from './types';
import table from './table.module.css';
import styles from './WatchlistPanel.module.css';

export function WatchlistPanel({ symbol, onSymbolSelect }: PanelProps) {
  const now = useMarketTime();
  const tickers = useMemo(() => SYMBOLS.map((info) => getTicker(info.symbol, now)), [now]);

  return (
    <table className={table.table}>
      <thead>
        <tr>
          <th>Symbol</th>
          <th>Last</th>
          <th>24h</th>
          <th>Volume</th>
        </tr>
      </thead>
      <tbody>
        {tickers.map((ticker) => {
          const selected = ticker.symbol === symbol;
          const direction = ticker.changePercent.startsWith('-') ? table.down : table.up;
          return (
            <tr
              key={ticker.symbol}
              className={`${styles.row} ${selected ? styles.selected : ''}`}
              aria-selected={selected}
              tabIndex={0}
              onClick={() => {
                onSymbolSelect(ticker.symbol);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') onSymbolSelect(ticker.symbol);
              }}
            >
              <td className={styles.symbol}>{ticker.symbol}</td>
              <td className={table.num}>{formatDecimal(ticker.lastPrice)}</td>
              <td className={`${table.num} ${direction}`}>{formatPercent(ticker.changePercent)}</td>
              <td className={`${table.num} ${table.muted}`}>{formatCompact(ticker.quoteVolume)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
