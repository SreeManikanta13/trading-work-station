/**
 * Market data as exposed to the UI. Prices and quantities are decimal strings exactly as
 * received from Binance; use decimal.js-light for arithmetic.
 */
export interface Ticker {
  symbol: string;
  lastPrice: string;
  /** 24h rolling-window change in percent, e.g. "-1.250". */
  changePercent: string;
  /** 24h rolling-window traded value in the quote asset. */
  quoteVolume: string;
  highPrice: string;
  lowPrice: string;
  /** Event time (ms) of the data. */
  time: number;
}

export interface BookLevel {
  price: string;
  quantity: string;
}

/** `live` only when the book is synchronised; otherwise no levels are shown. */
export type OrderBookStatus = 'syncing' | 'live' | 'error';

export interface OrderBookView {
  status: OrderBookStatus;
  /** Best bid first. */
  bids: BookLevel[];
  /** Best ask first. */
  asks: BookLevel[];
  lastUpdateId: number | null;
  /** Human-readable reason when status is `error` (e.g. snapshot failed, retrying). */
  message: string | null;
}

export type TradeSide = 'buy' | 'sell';

export interface Trade {
  /** Binance aggregate trade id. */
  id: number;
  /** Trade time, epoch ms. */
  time: number;
  price: string;
  quantity: string;
  /** Aggressor (taker) side. */
  side: TradeSide;
}

/** `stale` while the stream is disconnected; the data shown may be out of date. */
export type FeedStatus = 'loading' | 'live' | 'stale' | 'error';

export interface TradeTape {
  status: FeedStatus;
  /** Newest first, bounded. */
  trades: Trade[];
}

export interface Candle {
  /** Open time, epoch seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleSeries {
  status: FeedStatus;
  /** Oldest first, bounded. */
  candles: Candle[];
  /** Incremented when history is (re)loaded, so charts know to replace rather than update. */
  historyVersion: number;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting';

export interface ConnectionState {
  status: ConnectionStatus;
  /** Host currently used (or being tried). */
  host: string | null;
  /** Number of streams subscribed on the current connection. */
  streamCount: number;
}
