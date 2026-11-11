import { SYMBOL_NAMES } from '../market/symbols';
import { formatCompact, formatFixed, formatPercent } from '../market/format';
import { usePrecision, useTickers } from '../market/hooks';
import type { Ticker } from '../market/types';
import type { PanelProps } from './types';
import table from './table.module.css';
import styles from './WatchlistPanel.module.css';

export function WatchlistPanel({ symbol, onSymbolSelect }: PanelProps) {
  const tickers = useTickers(SYMBOL_NAMES);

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
        {SYMBOL_NAMES.map((name) => (
          <WatchlistRow
            key={name}
            symbol={name}
            ticker={tickers[name]}
            selected={name === symbol}
            onSelect={() => {
              onSymbolSelect(name);
            }}
          />
        ))}
      </tbody>
    </table>
  );
}

interface WatchlistRowProps {
  symbol: string;
  ticker: Ticker | undefined;
  selected: boolean;
  onSelect: () => void;
}

function WatchlistRow({ symbol, ticker, selected, onSelect }: WatchlistRowProps) {
  const { priceDecimals } = usePrecision(symbol);
  const direction = ticker?.changePercent.startsWith('-') ? table.down : table.up;
  return (
    <tr
      className={`${styles.row} ${selected ? styles.selected : ''}`}
      aria-selected={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onSelect();
      }}
    >
      <td className={styles.symbol}>{symbol}</td>
      <td className={table.num}>{ticker ? formatFixed(ticker.lastPrice, priceDecimals) : '—'}</td>
      <td className={`${table.num} ${ticker ? direction : table.muted}`}>
        {ticker ? formatPercent(formatFixed(ticker.changePercent, 2)) : '—'}
      </td>
      <td className={`${table.num} ${table.muted}`}>{ticker ? formatCompact(ticker.quoteVolume) : '—'}</td>
    </tr>
  );
}
