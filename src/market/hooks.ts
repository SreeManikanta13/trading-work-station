import { useEffect } from 'react';
import { getMarketData } from './engine';
import { useMarketDataStore } from './store';
import { fallbackPrecision, type SymbolPrecision } from './symbols';
import type { CandleSeries, ConnectionState, OrderBookView, Ticker, TradeTape } from './types';

/*
 * Each hook registers interest in data with the engine while the component is mounted and reads
 * the published result from the store. The engine deduplicates identical requests.
 */

export function useTickers(symbols: readonly string[]): Record<string, Ticker> {
  const key = symbols.join(',');
  useEffect(() => getMarketData().watchTickers(key.split(',')), [key]);
  return useMarketDataStore((s) => s.tickers);
}

export function useOrderBook(symbol: string): OrderBookView | undefined {
  useEffect(() => getMarketData().watchOrderBook(symbol), [symbol]);
  return useMarketDataStore((s) => s.orderBooks[symbol]);
}

export function useTradeTape(symbol: string): TradeTape | undefined {
  useEffect(() => getMarketData().watchTrades(symbol), [symbol]);
  return useMarketDataStore((s) => s.tradeTapes[symbol]);
}

export function useCandles(symbol: string): CandleSeries | undefined {
  useEffect(() => getMarketData().watchCandles(symbol), [symbol]);
  return useMarketDataStore((s) => s.candles[symbol]);
}

export function usePrecision(symbol: string): SymbolPrecision {
  return useMarketDataStore((s) => s.precision[symbol]) ?? fallbackPrecision(symbol);
}

export function useStreamDelay(): number {
  return useMarketDataStore((s) => s.streamDelayMs);
}

export function useConnection(): ConnectionState {
  return useMarketDataStore((s) => s.connection);
}
