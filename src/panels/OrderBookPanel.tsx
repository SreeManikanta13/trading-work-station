import { memo, useMemo, useRef } from 'react';
import Decimal from 'decimal.js-light';
import { PanelMessage } from '../components/PanelMessage/PanelMessage';
import { orderBookStatus } from '../market/dataStatus';
import { PUBLISHED_DEPTH } from '../market/feeds/depthFeed';
import { formatFixed } from '../market/format';
import { useConnection, useOrderBook, usePrecision, useStreamDelay } from '../market/hooks';
import { useNow } from '../market/useNow';
import type { BookLevel } from '../market/types';
import { countRender } from '../renderCounter';
import type { PanelProps } from './types';
import styles from './OrderBookPanel.module.css';
import { useVisibleRows } from './useVisibleRows';

const ROW_HEIGHT = 20;
/** Header row + spread bar. */
const CHROME_HEIGHT = 44;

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
  countRender(`OrderBook:${symbol}`);
  const book = useOrderBook(symbol);
  const { priceDecimals, quantityDecimals } = usePrecision(symbol);
  const status = orderBookStatus(book, useConnection(), useNow(), useStreamDelay());
  const containerRef = useRef<HTMLDivElement>(null);
  // Levels per side that fit (each side gets half the height); clipped levels are not rendered.
  const totalRows = useVisibleRows(containerRef, ROW_HEIGHT, { fallback: PUBLISHED_DEPTH * 2, reserved: CHROME_HEIGHT, buffer: 2 });
  const levelsPerSide = Math.min(PUBLISHED_DEPTH, Math.ceil(totalRows / 2));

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
    let message;
    if (status.state === 'error' || status.state === 'invalid') {
      const title = status.state === 'invalid' ? 'Order book out of sync' : 'Order book unavailable';
      message = <PanelMessage tone="error" title={title} detail={status.detail} />;
    } else {
      const title = status.state === 'reconnecting' ? 'Reconnecting…' : 'Synchronising order book…';
      message = <PanelMessage title={title} detail={status.detail} />;
    }
    // The container stays mounted so its size is known as soon as the book goes live.
    return (
      <div ref={containerRef} className={styles.book}>
        {message}
      </div>
    );
  }

  const renderRow = (row: DepthRow, side: 'bid' | 'ask') => (
    <BookRow
      key={row.price}
      side={side}
      price={formatFixed(row.price, priceDecimals)}
      quantity={formatFixed(row.quantity, quantityDecimals)}
      total={formatFixed(row.cumulative.toString(), quantityDecimals)}
      depth={row.cumulative.div(view.maxCumulative).toFixed(3)}
    />
  );

  return (
    <div
      ref={containerRef}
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
        {view.asks.slice(0, levelsPerSide).map((row) => renderRow(row, 'ask'))}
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
        {view.bids.slice(0, levelsPerSide).map((row) => renderRow(row, 'bid'))}
      </div>
    </div>
  );
}

interface BookRowProps {
  side: 'bid' | 'ask';
  price: string;
  quantity: string;
  total: string;
  /** Cumulative depth as a fraction of the deepest side, "0.000"–"1.000". */
  depth: string;
}

/** Memoised: only levels whose displayed values changed re-render. */
const BookRow = memo(function BookRow({ side, price, quantity, total, depth }: BookRowProps) {
  return (
    <div className={styles.row} role="row" data-side={side}>
      <span
        className={`${styles.depthBar} ${side === 'bid' ? styles.bidBar : styles.askBar}`}
        style={{ transform: `scaleX(${depth})` }}
        aria-hidden="true"
      />
      <span role="cell" className={side === 'bid' ? styles.bidPrice : styles.askPrice}>
        {price}
      </span>
      <span role="cell">{quantity}</span>
      <span role="cell" className={styles.total}>
        {total}
      </span>
    </div>
  );
});
