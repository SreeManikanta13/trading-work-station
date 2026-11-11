import { candleStatus, isTickerStale, orderBookStatus, tradeTapeStatus, watchlistStatus } from './dataStatus';
import type { ConnectionState, OrderBookView, Ticker, TradeTape } from './types';

const NOW = 1_000_000;
const open: ConnectionState = { status: 'open', host: 'wss://x', streamCount: 3, attempt: 0 };
const reconnecting: ConnectionState = { status: 'reconnecting', host: 'wss://x', streamCount: 0, attempt: 2 };
const connecting: ConnectionState = { status: 'connecting', host: 'wss://x', streamCount: 0, attempt: 0 };

const book = (patch: Partial<OrderBookView>): OrderBookView => ({
  status: 'syncing',
  bids: [],
  asks: [],
  lastUpdateId: null,
  syncReason: 'initial',
  message: null,
  updatedAt: null,
  ...patch,
});
const liveBook = (updatedAt = NOW) => book({ status: 'live', syncReason: null, lastUpdateId: 42, updatedAt });

describe('orderBookStatus', () => {
  it('is not live just because the WebSocket is connected', () => {
    expect(orderBookStatus(undefined, open, NOW).state).toBe('loading');
    expect(orderBookStatus(book({}), open, NOW).state).toBe('syncing');
  });

  it('is live only after snapshot synchronisation, while updates keep arriving', () => {
    expect(orderBookStatus(liveBook(), open, NOW)).toEqual({ state: 'live', detail: 'Synchronised · update id 42' });
    expect(orderBookStatus(liveBook(NOW - 11_000), open, NOW).state).toBe('stale');
  });

  it('distinguishes an invalidated book (gap) from initial synchronisation', () => {
    expect(orderBookStatus(book({ syncReason: 'gap' }), open, NOW).state).toBe('invalid');
  });

  it('reports reconnecting while the book is discarded after a disconnect', () => {
    expect(orderBookStatus(book({ syncReason: 'disconnected' }), reconnecting, NOW).state).toBe('reconnecting');
    expect(orderBookStatus(book({ syncReason: 'disconnected' }), open, NOW).state).toBe('syncing');
    expect(orderBookStatus(book({ syncReason: 'initial' }), connecting, NOW).state).toBe('loading');
  });

  it('reports snapshot failures as errors', () => {
    const status = orderBookStatus(book({ status: 'error', syncReason: 'snapshot-failed', message: 'HTTP 500' }), open, NOW);
    expect(status).toEqual({ state: 'error', detail: 'HTTP 500' });
  });
});

describe('tradeTapeStatus', () => {
  const tape = (patch: Partial<TradeTape>): TradeTape => ({ status: 'live', trades: [], updatedAt: NOW, ...patch });

  it('is live while trades stream, reconnecting when the connection drops', () => {
    expect(tradeTapeStatus(tape({}), open, NOW).state).toBe('live');
    expect(tradeTapeStatus(tape({}), reconnecting, NOW).state).toBe('reconnecting');
    expect(tradeTapeStatus(tape({ status: 'stale' }), open, NOW).state).toBe('reconnecting');
  });

  it('flags a long silence as stale and failures as errors', () => {
    expect(tradeTapeStatus(tape({ updatedAt: NOW - 121_000 }), open, NOW).state).toBe('stale');
    expect(tradeTapeStatus(tape({ status: 'error' }), open, NOW).state).toBe('error');
    expect(tradeTapeStatus(undefined, open, NOW).state).toBe('loading');
  });
});

describe('candleStatus', () => {
  it('goes stale when the forming candle stops updating', () => {
    const series = { status: 'live' as const, candles: [], historyVersion: 1, updatedAt: NOW - 16_000 };
    expect(candleStatus(series, open, NOW).state).toBe('stale');
    expect(candleStatus({ ...series, updatedAt: NOW }, open, NOW).state).toBe('live');
  });
});

describe('watchlist', () => {
  const ticker = (symbol: string, receivedAt = NOW): Ticker => ({
    symbol,
    lastPrice: '1',
    changePercent: '0',
    quoteVolume: '1',
    highPrice: '1',
    lowPrice: '1',
    time: receivedAt,
    receivedAt,
  });

  it('reports live, partially loaded, stale and reconnecting states', () => {
    const symbols = ['A', 'B'];
    expect(watchlistStatus({ A: ticker('A'), B: ticker('B') }, symbols, open, NOW).state).toBe('live');
    expect(watchlistStatus({ A: ticker('A') }, symbols, open, NOW).state).toBe('loading');
    expect(watchlistStatus({ A: ticker('A'), B: ticker('B', NOW - 20_000) }, symbols, open, NOW)).toEqual({
      state: 'stale',
      detail: 'Not updating: B',
    });
    expect(watchlistStatus({ A: ticker('A'), B: ticker('B') }, symbols, reconnecting, NOW).state).toBe('reconnecting');
  });

  it('marks individual tickers stale', () => {
    expect(isTickerStale(ticker('A'), open, NOW)).toBe(false);
    expect(isTickerStale(ticker('A', NOW - 11_000), open, NOW)).toBe(true);
    expect(isTickerStale(ticker('A'), reconnecting, NOW)).toBe(true);
    expect(isTickerStale(undefined, open, NOW)).toBe(true);
  });
});

describe('initial connection that keeps failing', () => {
  const failing = (attempt: number): ConnectionState => ({ status: 'connecting', host: 'wss://x', streamCount: 0, attempt });

  it('is loading for the first attempts, then an error with the attempt count', () => {
    expect(orderBookStatus(undefined, failing(1), NOW).state).toBe('loading');
    expect(orderBookStatus(undefined, failing(2), NOW).state).toBe('loading');
    const status = orderBookStatus(undefined, failing(3), NOW);
    expect(status.state).toBe('error');
    expect(status.detail).toContain('attempt 3');
    expect(tradeTapeStatus({ status: 'live', trades: [], updatedAt: NOW }, failing(4), NOW).state).toBe('error');
  });
});
