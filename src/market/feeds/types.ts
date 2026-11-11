import type { MarketRestApi } from '../binance/restClient';
import type { ConnectionEvent, MarketStreamApi } from '../binance/streamClient';
import type { CandleSeries, OrderBookView, Ticker, TradeTape } from '../types';

export interface FeedContext {
  rest: MarketRestApi;
  stream: MarketStreamApi;
  /**
   * Tells the engine this feed has new data; the engine publishes it on its next throttled flush.
   * `immediate` publishes right away: used when data becomes invalid, so it never stays on screen.
   */
  markDirty: (immediate?: boolean) => void;
  /** Reports a Binance event time (ms) so the engine can detect delayed processing. */
  observeEventTime: (eventTime: number) => void;
}

export type FeedSnapshot =
  | { collection: 'tickers'; value: Ticker | null }
  | { collection: 'orderBooks'; value: OrderBookView }
  | { collection: 'tradeTapes'; value: TradeTape }
  | { collection: 'candles'; value: CandleSeries };

/** A feed owns one kind of data for one symbol: its stream subscription, REST backfill and state. */
export interface Feed {
  readonly symbol: string;
  readonly collection: FeedSnapshot['collection'];
  start(): void;
  stop(): void;
  onConnectionEvent(event: ConnectionEvent): void;
  snapshot(): FeedSnapshot;
}
