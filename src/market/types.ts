/**
 * Market data shapes used by the panels. Prices and quantities are decimal strings,
 * as they will be when they come from the exchange API; use decimal.js-light for arithmetic.
 */
export interface Ticker {
  symbol: string;
  lastPrice: string;
  /** 24h change in percent, e.g. "-1.25". */
  changePercent: string;
  /** 24h traded value in the quote currency. */
  quoteVolume: string;
}

export interface BookLevel {
  price: string;
  quantity: string;
}

export interface OrderBook {
  /** Best (highest) bid first. */
  bids: BookLevel[];
  /** Best (lowest) ask first. */
  asks: BookLevel[];
}

export type TradeSide = 'buy' | 'sell';

export interface Trade {
  id: string;
  /** Epoch milliseconds. */
  time: number;
  price: string;
  quantity: string;
  /** Aggressor side. */
  side: TradeSide;
}

export interface Candle {
  /** Candle open time, epoch seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
