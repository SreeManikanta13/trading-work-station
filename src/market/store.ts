import { create } from 'zustand';
import type { SymbolPrecision } from './symbols';
import type { CandleSeries, ConnectionState, OrderBookView, Ticker, TradeTape } from './types';

/**
 * Market data exposed to React. Written only by the market data engine, in throttled batches;
 * components only read from it.
 */
export interface MarketDataState {
  connection: ConnectionState;
  tickers: Record<string, Ticker>;
  orderBooks: Record<string, OrderBookView>;
  tradeTapes: Record<string, TradeTape>;
  candles: Record<string, CandleSeries>;
  precision: Record<string, SymbolPrecision>;
  /** How late stream events are being processed above the normal baseline, in ms (100 ms steps). */
  streamDelayMs: number;
}

export function initialMarketDataState(): MarketDataState {
  return {
    connection: { status: 'idle', host: null, streamCount: 0, attempt: 0 },
    tickers: {},
    orderBooks: {},
    tradeTapes: {},
    candles: {},
    precision: {},
    streamDelayMs: 0,
  };
}

export const useMarketDataStore = create<MarketDataState>()(() => initialMarketDataState());
