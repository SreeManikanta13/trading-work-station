import { useMemo } from 'react';
import Decimal from 'decimal.js-light';
import { PanelMessage } from '../components/PanelMessage/PanelMessage';
import { formatFixed } from '../market/format';
import { useOrderBook, usePrecision } from '../market/hooks';
import type { BookLevel } from '../market/types';
import type { PanelProps } from './types';
import styles from './OrderBookPanel.module.css';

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
 * Asks above, bids below, spread pinned in the middle. Levels are only shown while the local book
 * is synchronised; otherwise the panel says it is (re)synchronising.
 */
export function OrderBookPanel({ symbol }: PanelProps) {
  const book = useOrderBook(symbol);
  const { priceDecimals, quantityDecimals } = usePrecision(symbol);

  const view = useMemo(() => {
    if (book?.status !== 'live') return null;
    const bids = withCumulative(book.bids);
    const asks = withCumulative(book.asks);
    const bidTotal = bids[bids.length - 1]?.cumulative ?? new Decimal(0);
    const askTotal = asks[asks.length - 1]?.cumulative ?? new Decimal(0);
    const max = bidTotal.greaterThan(askTotal) ? bidTotal : askTotal;
    const bestBid = book.bids[0]?.price;
    const bestAsk = book.asks[0]?.price;
    return {
      bids,
      asks,
      maxCumulative: max.isZero() ? new Decimal(1) : max,
      spread: bestBid && bestAsk ? new Decimal(bestAsk).minus(bestBid).toFixed(priceDecimals) : null,
    };
  }, [book, priceDecimals]);

  if (!view) {
    return book?.status === 'error' ? (
      <PanelMessage tone="error" title="Order book unavailable" detail={book.message} />
    ) : (
      <PanelMessage title="Synchronising order book…" detail={book?.message ?? `Waiting for ${symbol} depth data`} />
    );
  }

  const renderRow = (row: DepthRow, side: 'bid' | 'ask') => (
    <div key={row.price} className={styles.row} role="row" data-side={side}>
      <span
        className={`${styles.depthBar} ${side === 'bid' ? styles.bidBar : styles.askBar}`}
        style={{ width: `${row.cumulative.div(view.maxCumulative).times(100).toFixed(1)}%` }}
        aria-hidden="true"
      />
      <span role="cell" className={side === 'bid' ? styles.bidPrice : styles.askPrice}>
        {formatFixed(row.price, priceDecimals)}
      </span>
      <span role="cell">{formatFixed(row.quantity, quantityDecimals)}</span>
      <span role="cell" className={styles.total}>
        {formatFixed(row.cumulative.toString(), quantityDecimals)}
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
        {view.asks.map((row) => renderRow(row, 'ask'))}
      </div>
      <div className={styles.spread}>
        Spread <span className={styles.mono}>{view.spread ?? '—'}</span>
      </div>
      <div className={styles.side} role="rowgroup" aria-label="Bids">
        {view.bids.map((row) => renderRow(row, 'bid'))}
      </div>
    </div>
  );
}
