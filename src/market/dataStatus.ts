/**
 * Data-status rules for the panels, as pure functions of (data, connection, now).
 *
 *   live          synchronised and receiving updates
 *   loading       waiting for the first data / for the connection
 *   syncing       order book: snapshot synchronisation in progress (no levels shown)
 *   reconnecting  stream connection lost; anything shown is from before the drop
 *   stale         connected, but no updates for longer than expected
 *   invalid       order book lost sequence (gap); discarded and resynchronising
 *   error         a request failed; retrying
 *
 * A connected WebSocket alone never makes an order book live: only a successful snapshot
 * synchronisation does.
 */
import type { CandleSeries, ConnectionState, OrderBookView, Ticker, TradeTape } from './types';

export type DataState = 'live' | 'loading' | 'syncing' | 'reconnecting' | 'stale' | 'invalid' | 'error';

export interface DataStatus {
  state: DataState;
  /** Short explanation shown as a tooltip. */
  detail: string;
}

/** How long without updates before data counts as stale. */
const STALE_AFTER_MS = {
  /** `@ticker` pushes every second. */
  ticker: 10_000,
  /** `@depth@100ms` pushes whenever the book changes, constantly for liquid symbols. */
  orderBook: 10_000,
  /** `@kline_1m` pushes every 2 seconds. */
  candles: 15_000,
  /** Trades can legitimately pause on quiet symbols, so the threshold is generous. */
  trades: 120_000,
} as const;

const seconds = (ms: number) => `${Math.round(ms / 1000)}s`;

/** Events processed this late (above the normal baseline) make live data count as stale. */
const DELAYED_AFTER_MS = 3000;

function delayed(delayMs: number): DataStatus | null {
  return delayMs > DELAYED_AFTER_MS
    ? { state: 'stale', detail: `Data delayed by ${(delayMs / 1000).toFixed(1)}s — updates are arriving or being processed late` }
    : null;
}

/** Failed attempts before a connection that has never succeeded is reported as an error. */
export const CONNECT_FAILURES_BEFORE_ERROR = 3;

/** Status while the stream is not open, or null when it is. */
function connectionStatus(connection: ConnectionState): DataStatus | null {
  switch (connection.status) {
    case 'open':
      return null;
    case 'reconnecting':
      return { state: 'reconnecting', detail: 'Connection lost — showing data from before the disconnect' };
    case 'connecting':
      if (connection.attempt >= CONNECT_FAILURES_BEFORE_ERROR) {
        return {
          state: 'error',
          detail: `Can't connect to the market data stream (attempt ${connection.attempt}); retrying automatically. A firewall or network may be blocking WebSockets.`,
        };
      }
      return { state: 'loading', detail: 'Connecting to the market data stream' };
    case 'idle':
      return { state: 'loading', detail: 'Connecting to the market data stream' };
  }
}

export function orderBookStatus(view: OrderBookView | undefined, connection: ConnectionState, now: number, delayMs = 0): DataStatus {
  if (!view) return connectionStatus(connection) ?? { state: 'loading', detail: 'Waiting for depth data' };

  if (view.status === 'live') {
    const age = now - (view.updatedAt ?? now);
    if (age > STALE_AFTER_MS.orderBook) return { state: 'stale', detail: `No depth updates for ${seconds(age)}` };
    const late = delayed(delayMs);
    if (late) return late;
    return { state: 'live', detail: `Synchronised · update id ${String(view.lastUpdateId)}` };
  }
  if (view.status === 'error') return { state: 'error', detail: view.message ?? 'Order book snapshot failed — retrying' };

  switch (view.syncReason) {
    case 'gap':
      return { state: 'invalid', detail: view.message ?? 'Sequence gap — book discarded, resynchronising' };
    case 'disconnected':
      return connection.status === 'open'
        ? { state: 'syncing', detail: 'Resynchronising after reconnect' }
        : { state: 'reconnecting', detail: 'Book discarded — waiting for the connection' };
    default:
      return connectionStatus(connection) ?? { state: 'syncing', detail: 'Synchronising with a REST snapshot' };
  }
}

export function tradeTapeStatus(view: TradeTape | undefined, connection: ConnectionState, now: number, delayMs = 0): DataStatus {
  if (!view || view.status === 'loading') return connectionStatus(connection) ?? { state: 'loading', detail: 'Loading recent trades' };
  if (view.status === 'error' && view.trades.length === 0) return { state: 'error', detail: 'Could not load trades — retrying' };
  const offline = connectionStatus(connection);
  if (offline) return offline;
  if (view.status === 'stale') return { state: 'reconnecting', detail: 'Backfilling trades after reconnect' };
  const age = now - (view.updatedAt ?? now);
  if (age > STALE_AFTER_MS.trades) return { state: 'stale', detail: `No trades received for ${seconds(age)}` };
  return delayed(delayMs) ?? { state: 'live', detail: 'Streaming aggregate trades' };
}

export function candleStatus(view: CandleSeries | undefined, connection: ConnectionState, now: number, delayMs = 0): DataStatus {
  if (!view || view.status === 'loading') return connectionStatus(connection) ?? { state: 'loading', detail: 'Loading candles' };
  if (view.status === 'error' && view.candles.length === 0) return { state: 'error', detail: 'Could not load candles — retrying' };
  const offline = connectionStatus(connection);
  if (offline) return offline;
  if (view.status === 'stale') return { state: 'reconnecting', detail: 'Reloading candles after reconnect' };
  const age = now - (view.updatedAt ?? now);
  if (age > STALE_AFTER_MS.candles) return { state: 'stale', detail: `No candle updates for ${seconds(age)}` };
  return delayed(delayMs) ?? { state: 'live', detail: 'History loaded · current candle streaming' };
}

export function isTickerStale(ticker: Ticker | undefined, connection: ConnectionState, now: number): boolean {
  return !ticker || connection.status !== 'open' || now - ticker.receivedAt > STALE_AFTER_MS.ticker;
}

export function watchlistStatus(
  tickers: Record<string, Ticker>,
  symbols: readonly string[],
  connection: ConnectionState,
  now: number,
  delayMs = 0,
): DataStatus {
  const present = symbols.filter((s) => tickers[s]);
  if (present.length === 0) return connectionStatus(connection) ?? { state: 'loading', detail: 'Waiting for tickers' };
  const offline = connectionStatus(connection);
  if (offline) return offline;
  const stale = present.filter((s) => now - (tickers[s]?.receivedAt ?? 0) > STALE_AFTER_MS.ticker);
  if (stale.length > 0) return { state: 'stale', detail: `Not updating: ${stale.join(', ')}` };
  if (present.length < symbols.length) return { state: 'loading', detail: `${present.length} of ${symbols.length} symbols loaded` };
  return delayed(delayMs) ?? { state: 'live', detail: `${symbols.length} symbols streaming` };
}
