import { memo, useRef, useState } from 'react';
import { PanelMessage } from '../components/PanelMessage/PanelMessage';
import { formatFixed, formatTime } from '../market/format';
import { tradeTapeStatus } from '../market/dataStatus';
import { useConnection, usePrecision, useStreamDelay, useTradeTape } from '../market/hooks';
import { useNow } from '../market/useNow';
import { countRender } from '../renderCounter';
import type { Trade } from '../market/types';
import type { PanelProps } from './types';
import table from './table.module.css';
import styles from './TradeTapePanel.module.css';
import { useVisibleRows } from './useVisibleRows';

/** Maximum trades rendered (when scrolled); the feed retains more (bounded) for backfill and deduplication. */
const DISPLAYED_TRADES = 60;
const ROW_HEIGHT = 20;
const HEADER_HEIGHT = 22;

export function TradeTapePanel({ symbol }: PanelProps) {
  countRender(`TradeTape:${symbol}`);
  const tape = useTradeTape(symbol);
  const { priceDecimals, quantityDecimals } = usePrecision(symbol);
  const status = tradeTapeStatus(tape, useConnection(), useNow(), useStreamDelay());
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const visibleRows = useVisibleRows(containerRef, ROW_HEIGHT, { fallback: DISPLAYED_TRADES, reserved: HEADER_HEIGHT, buffer: 3 });
  // Only rows that fit are rendered; once the user scrolls the tape, all retained rows are.
  const rowCount = scrolled ? DISPLAYED_TRADES : visibleRows;

  // Anything not live (history only, reconnecting, stale, error) is dimmed.
  const dimmed = status.state !== 'live';
  const empty = !tape || tape.trades.length === 0;

  return (
    <div
      ref={containerRef}
      className={styles.container}
      onScroll={(event) => {
        setScrolled(event.currentTarget.scrollTop > 0);
      }}
    >
      {empty ? (
        status.state === 'error' ? (
          <PanelMessage tone="error" title="Trades unavailable" detail={status.detail} />
        ) : (
          <PanelMessage title="Loading trades…" detail={status.detail} />
        )
      ) : (
        <table className={`${table.table} ${styles.tape} ${dimmed ? styles.stale : ''}`} aria-label={`${symbol} trades`}>
          {/*
            table-layout: fixed, so new rows never re-measure the table. Time (HH:MM:SS), Quantity
            and Side get fixed pixel widths sized for their content; Price (the widest value) gets
            the rest. Fits without truncation from ~260 px wide panels.
          */}
          <colgroup>
            <col style={{ width: 70 }} />
            <col />
            <col style={{ width: 70 }} />
            <col style={{ width: 34 }} />
          </colgroup>
          <thead>
            <tr>
              <th>Time</th>
              <th>Price</th>
              <th>Quantity</th>
              <th>Side</th>
            </tr>
          </thead>
          <tbody>
            {tape.trades.slice(0, rowCount).map((trade) => (
              <TradeRow key={trade.id} trade={trade} priceDecimals={priceDecimals} quantityDecimals={quantityDecimals} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface TradeRowProps {
  trade: Trade;
  priceDecimals: number;
  quantityDecimals: number;
}

/** Memoised: when new trades arrive only their rows render; existing rows are untouched. */
const TradeRow = memo(function TradeRow({ trade, priceDecimals, quantityDecimals }: TradeRowProps) {
  const sideClass = trade.side === 'buy' ? table.up : table.down;
  return (
    <tr>
      <td className={`${table.num} ${table.muted}`}>{formatTime(trade.time)}</td>
      <td className={`${table.num} ${sideClass}`}>{formatFixed(trade.price, priceDecimals)}</td>
      <td className={table.num}>{formatFixed(trade.quantity, quantityDecimals)}</td>
      <td className={sideClass}>{trade.side === 'buy' ? 'Buy' : 'Sell'}</td>
    </tr>
  );
});
