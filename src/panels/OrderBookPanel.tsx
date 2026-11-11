import { useMemo } from 'react';
import Decimal from 'decimal.js-light';
import { PanelMessage } from '../components/PanelMessage/PanelMessage';
import { orderBookStatus } from '../market/dataStatus';
import { formatFixed } from '../market/format';
import { useConnection, useOrderBook, usePrecision } from '../market/hooks';
import { useNow } from '../market/useNow';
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
 * Asks (red) above, bids (green) below, with a spread/mid bar pinned between them. Levels are only
 * rendered while the local book is synchronised. Updates arrive at most every 250 ms; rows are
 * keyed by price and have fixed heights, so the layout doesn't jump between updates.
 */
export function OrderBookPanel({ symbol }: PanelProps) {
  const book = useOrderBook(symbol);
  const { priceDecimals, quantityDecimals } = usePrecision(symbol);
  const status = orderBookStatus(book, useConnection(), useNow());

  const view = useMemo(() => {
    if (book?.status !== 'live') return null;
    const bids = withCumulative(book.bids);
    const asks = withCumulative(book.asks);
    const bidTotal = bids[bids.length - 1]?.cumulative ?? new Decimal(0);
    const askTotal = asks[asks.length - 1]?.cumulative ?? new Decimal(0);
    const max = bidTotal.greaterThan(askTotal) ? bidTotal : askTotal;
    const bestBid = book.bids[0]?.price;
    const bestAsk = book.asks[0]?.price;
    let spread: { value: string; bps: string; mid: string } | null = null;
    if (bestBid && bestAsk) {
      const bid = new Decimal(bestBid);
      const ask = new Decimal(bestAsk);
      const mid = bid.plus(ask).div(2);
      const value = ask.minus(bid);
      const bps = value.div(mid).times(10_000);
      spread = {
        value: value.toFixed(priceDecimals),
        // Very tight spreads (e.g. 0.01 on BTC) are well under 0.01 bps: don't show them as zero.
        bps: bps.greaterThan(0) && bps.lessThan(0.01) ? '<0.01' : bps.toFixed(2),
        mid: mid.toFixed(priceDecimals + 1),
      };
    }
    return { bids, asks, maxCumulative: max.isZero() ? new Decimal(1) : max, spread };
  }, [book, priceDecimals]);

  if (!view) {
    if (status.state === 'error' || status.state === 'invalid') {
      const title = status.state === 'invalid' ? 'Order book out of sync' : 'Order book unavailable';
      return <PanelMessage tone="error" title={title} detail={status.detail} />;
    }
    const title = status.state === 'reconnecting' ? 'Reconnecting…' : 'Synchronising order book…';
    return <PanelMessage title={title} detail={status.detail} />;
  }

  const renderRow = (row: DepthRow, side: 'bid' | 'ask') => (
    <div key={row.price} className={styles.row} role="row" data-side={side}>
      <span
        className={`${styles.depthBar} ${side === 'bid' ? styles.bidBar : styles.askBar}`}
        style={{ transform: `scaleX(${row.cumulative.div(view.maxCumulative).toFixed(4)})` }}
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
    <div
      className={`${styles.book} ${status.state === 'stale' ? styles.stale : ''}`}
      role="table"
      aria-label={`${symbol} order book`}
    >
      <div className={`${styles.row} ${styles.headerRow}`} role="row">
        <span role="columnheader">Price</span>
        <span role="columnheader">Quantity</span>
        <span role="columnheader">Total</span>
      </div>
      {/* column-reverse keeps the best ask next to the spread and clips the far levels at the top */}
      <div className={`${styles.side} ${styles.asks}`} role="rowgroup" aria-label="Asks">
        {view.asks.map((row) => renderRow(row, 'ask'))}
      </div>
      <div className={styles.spread} aria-label="Spread">
        {view.spread ? (
          <>
            <span className={styles.mid} title="Mid price">
              {formatFixed(view.spread.mid, priceDecimals + 1)}
            </span>
            <span className={styles.spreadValue} title="Spread (basis points)">
              Spread {formatFixed(view.spread.value, priceDecimals)} · {view.spread.bps} bps
            </span>
          </>
        ) : (
          <span className={styles.spreadValue}>One side of the book is empty</span>
        )}
      </div>
      <div className={`${styles.side} ${styles.bids}`} role="rowgroup" aria-label="Bids">
        {view.bids.map((row) => renderRow(row, 'bid'))}
      </div>
    </div>
  );
}
