import { useMemo } from 'react';
import Decimal from 'decimal.js-light';
import { getOrderBook } from '../market/mockMarket';
import { formatDecimal } from '../market/format';
import { getSymbolInfo } from '../market/symbols';
import { useMarketTime } from '../market/useMarketTime';
import type { BookLevel } from '../market/types';
import type { PanelProps } from './types';
import styles from './OrderBookPanel.module.css';

const DEPTH = 20;

interface DepthRow extends BookLevel {
  cumulative: Decimal;
}

function withCumulative(levels: BookLevel[]): DepthRow[] {
  let total = new Decimal(0);
  return levels.map((level) => {
    total = total.plus(level.quantity);
    return { ...level, cumulative: total };
  });
}

/**
 * Asks above, bids below, with the spread pinned in the middle. Each side fills half of the
 * available height and levels further from the touch are clipped first.
 */
export function OrderBookPanel({ symbol }: PanelProps) {
  const now = useMarketTime();
  const { quantityDecimals } = getSymbolInfo(symbol);

  const { asks, bids, spread, maxCumulative } = useMemo(() => {
    const book = getOrderBook(symbol, now, DEPTH);
    const bidRows = withCumulative(book.bids);
    const askRows = withCumulative(book.asks);
    const bidTotal = bidRows[bidRows.length - 1]?.cumulative ?? new Decimal(1);
    const askTotal = askRows[askRows.length - 1]?.cumulative ?? new Decimal(1);
    return {
      bids: bidRows,
      asks: askRows,
      spread: new Decimal(book.asks[0]?.price ?? 0).minus(book.bids[0]?.price ?? 0),
      maxCumulative: bidTotal.greaterThan(askTotal) ? bidTotal : askTotal,
    };
  }, [symbol, now]);

  const renderRow = (row: DepthRow, side: 'bid' | 'ask') => (
    <div key={row.price} className={styles.row} role="row" data-side={side}>
      <span
        className={`${styles.depthBar} ${side === 'bid' ? styles.bidBar : styles.askBar}`}
        style={{ width: `${row.cumulative.div(maxCumulative).times(100).toFixed(1)}%` }}
        aria-hidden="true"
      />
      <span role="cell" className={side === 'bid' ? styles.bidPrice : styles.askPrice}>
        {formatDecimal(row.price)}
      </span>
      <span role="cell">{formatDecimal(row.quantity)}</span>
      <span role="cell" className={styles.total}>
        {formatDecimal(row.cumulative.toFixed(quantityDecimals))}
      </span>
    </div>
  );

  return (
    <div className={styles.book} role="table" aria-label={`${symbol} order book`}>
      <div className={`${styles.row} ${styles.headerRow}`} role="row">
        <span role="columnheader">Price</span>
        <span role="columnheader">Quantity</span>
        <span role="columnheader">Total</span>
      </div>
      {/* column-reverse keeps the best ask next to the spread and clips the far levels at the top */}
      <div className={`${styles.side} ${styles.asks}`} role="rowgroup" aria-label="Asks">
        {asks.map((row) => renderRow(row, 'ask'))}
      </div>
      <div className={styles.spread}>
        Spread <span className={styles.mono}>{formatDecimal(spread.toString())}</span>
      </div>
      <div className={styles.side} role="rowgroup" aria-label="Bids">
        {bids.map((row) => renderRow(row, 'bid'))}
      </div>
    </div>
  );
}
