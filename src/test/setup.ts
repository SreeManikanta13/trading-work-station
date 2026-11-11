import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { setMarketData, type MarketDataSource } from '../market/engine';
import { initialMarketDataState, useMarketDataStore } from '../market/store';

/** Tests never touch the network: components get a market data source that does nothing. */
const offlineSource: MarketDataSource = {
  watchTickers: () => () => undefined,
  watchOrderBook: () => () => undefined,
  watchTrades: () => () => undefined,
  watchCandles: () => () => undefined,
};

beforeEach(() => {
  setMarketData(offlineSource);
  useMarketDataStore.setState(initialMarketDataState());
});

afterEach(() => {
  cleanup();
});
