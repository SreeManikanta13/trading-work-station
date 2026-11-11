import { BinanceRestClient, type MarketRestApi } from './binance/restClient';
import { BinanceStreamClient, type MarketStreamApi } from './binance/streamClient';
import { backoffDelay } from './backoff';
import { DepthFeed } from './feeds/depthFeed';
import { KlineFeed } from './feeds/klineFeed';
import { TickerFeed, TickerSnapshotLoader } from './feeds/tickerFeed';
import { TradeFeed } from './feeds/tradeFeed';
import type { Feed, FeedContext } from './feeds/types';
import { DelayTracker } from './delayTracker';
import { useMarketDataStore, type MarketDataState } from './store';
import { SYMBOL_NAMES, decimalsFromStep, type SymbolPrecision } from './symbols';

/** What the UI needs from the market data layer. Each call returns a release function. */
export interface MarketDataSource {
  watchTickers(symbols: readonly string[]): () => void;
  watchOrderBook(symbol: string): () => void;
  watchTrades(symbol: string): () => void;
  watchCandles(symbol: string): () => void;
}

type Collection = 'tickers' | 'orderBooks' | 'tradeTapes' | 'candles';

interface Entry {
  feed: Feed;
  refs: number;
  stopTimer: ReturnType<typeof setTimeout> | null;
}

interface EngineOptions {
  rest: MarketRestApi;
  stream: MarketStreamApi;
  store?: typeof useMarketDataStore;
  /** How often accumulated changes are published to the store. */
  flushIntervalMs?: number;
  /** Keep a feed alive this long after its last watcher leaves (avoids churn on quick switches). */
  releaseDelayMs?: number;
}

/**
 * Market data engine, independent of React.
 *
 * - One feed per (data type, symbol), reference counted across all watchers, so panels that
 *   need the same data share one subscription.
 * - Feeds process every stream message themselves; the engine only collects which feeds changed
 *   and publishes their current state to the Zustand store at most every `flushIntervalMs`.
 * - Connection events (lost / reopen) are forwarded to every feed so they can resynchronise.
 */
export class MarketDataEngine implements MarketDataSource {
  private readonly rest: MarketRestApi;
  private readonly stream: MarketStreamApi;
  private readonly store: typeof useMarketDataStore;
  private readonly flushIntervalMs: number;
  private readonly releaseDelayMs: number;
  private readonly tickerLoader: TickerSnapshotLoader;
  private readonly entries = new Map<string, Entry>();
  private readonly dirty = new Set<string>();
  private readonly removed = new Map<string, Pick<Feed, 'collection' | 'symbol'>>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly delay = new DelayTracker();
  private precisionRequested = false;
  private precisionTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor({ rest, stream, store = useMarketDataStore, flushIntervalMs = 250, releaseDelayMs = 3000 }: EngineOptions) {
    this.rest = rest;
    this.stream = stream;
    this.store = store;
    this.flushIntervalMs = flushIntervalMs;
    this.releaseDelayMs = releaseDelayMs;
    this.tickerLoader = new TickerSnapshotLoader(rest);
    stream.onConnectionEvent((event) => {
      this.entries.forEach((entry) => {
        entry.feed.onConnectionEvent(event);
      });
    });
  }

  watchTickers(symbols: readonly string[]): () => void {
    this.loadPrecision();
    const releases = symbols.map((symbol) =>
      this.acquire(`ticker:${symbol}`, (ctx) => new TickerFeed(symbol, ctx, this.tickerLoader)),
    );
    return () => {
      releases.forEach((release) => {
        release();
      });
    };
  }

  watchOrderBook(symbol: string): () => void {
    this.loadPrecision();
    return this.acquire(`depth:${symbol}`, (ctx) => new DepthFeed(symbol, ctx));
  }

  watchTrades(symbol: string): () => void {
    this.loadPrecision();
    return this.acquire(`trades:${symbol}`, (ctx) => new TradeFeed(symbol, ctx));
  }

  watchCandles(symbol: string): () => void {
    this.loadPrecision();
    return this.acquire(`candles:${symbol}`, (ctx) => new KlineFeed(symbol, ctx));
  }

  /** Stops every feed and pending timer immediately (used on teardown). */
  dispose(): void {
    this.disposed = true;
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (this.precisionTimer !== null) clearTimeout(this.precisionTimer);
    this.precisionTimer = null;
    this.tickerLoader.dispose();
    this.entries.forEach((entry) => {
      if (entry.stopTimer !== null) clearTimeout(entry.stopTimer);
      entry.feed.stop();
    });
    this.entries.clear();
    this.dirty.clear();
    this.removed.clear();
  }

  /** Number of feeds running (for tests and diagnostics). */
  get activeFeedKeys(): string[] {
    return [...this.entries.keys()];
  }

  private acquire(key: string, create: (ctx: FeedContext) => Feed): () => void {
    if (this.disposed) return () => undefined;
    let entry = this.entries.get(key);
    if (entry) {
      entry.refs++;
      if (entry.stopTimer !== null) clearTimeout(entry.stopTimer);
      entry.stopTimer = null;
    } else {
      const feed = create({
        rest: this.rest,
        stream: this.stream,
        markDirty: (immediate) => {
          this.markDirty(key, immediate);
        },
        observeEventTime: (eventTime) => {
          this.delay.observe(eventTime);
        },
      });
      entry = { feed, refs: 1, stopTimer: null };
      this.entries.set(key, entry);
      this.removed.delete(key);
      feed.start();
      this.markDirty(key);
    }

    const owned = entry;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      owned.refs--;
      if (owned.refs > 0) return;
      owned.stopTimer = setTimeout(() => {
        if (this.entries.get(key) !== owned || owned.refs > 0) return;
        owned.feed.stop();
        this.entries.delete(key);
        this.dirty.delete(key);
        this.removed.set(key, { collection: owned.feed.collection, symbol: owned.feed.symbol });
        this.scheduleFlush();
      }, this.releaseDelayMs);
    };
  }

  private markDirty(key: string, immediate = false): void {
    this.dirty.add(key);
    if (immediate) {
      if (this.flushTimer !== null) clearTimeout(this.flushTimer);
      this.flushTimer = null;
      this.flush();
      return;
    }
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, this.flushIntervalMs);
  }

  /** Publishes the state of every changed feed in a single store update. */
  flush(): void {
    if (this.dirty.size === 0 && this.removed.size === 0) return;
    const state = this.store.getState();
    // Only collections that actually change get a new object, so components selecting another
    // collection (e.g. the watchlist's tickers while only depth changed) are not re-rendered.
    const next: Partial<Pick<MarketDataState, Collection>> = {};
    const writable = <C extends Collection>(collection: C): MarketDataState[C] => {
      next[collection] ??= { ...state[collection] };
      return next[collection] as MarketDataState[C];
    };
    for (const { collection, symbol } of this.removed.values()) {
      // Removing data for stopped feeds keeps memory bounded to what is being watched.
      if (symbol in state[collection]) Reflect.deleteProperty(writable(collection), symbol);
    }
    this.removed.clear();
    for (const key of this.dirty) {
      const feed = this.entries.get(key)?.feed;
      if (!feed) continue;
      const snapshot = feed.snapshot();
      switch (snapshot.collection) {
        case 'tickers':
          if (snapshot.value) writable('tickers')[feed.symbol] = snapshot.value;
          break;
        case 'orderBooks':
          writable('orderBooks')[feed.symbol] = snapshot.value;
          break;
        case 'tradeTapes':
          writable('tradeTapes')[feed.symbol] = snapshot.value;
          break;
        case 'candles':
          writable('candles')[feed.symbol] = snapshot.value;
          break;
      }
    }
    this.dirty.clear();
    // Published in 100 ms steps so small jitter doesn't re-render the status indicators.
    const delay = Math.round(this.delay.delayMs / 100) * 100;
    const patch: Partial<MarketDataState> = next;
    if (delay !== state.streamDelayMs) patch.streamDelayMs = delay;
    if (Object.keys(patch).length > 0) this.store.setState(patch);
  }

  /** Loads tick/step sizes once from exchangeInfo, retrying with backoff on failure. */
  private loadPrecision(attempt = 0): void {
    if (this.disposed || (this.precisionRequested && attempt === 0)) return;
    this.precisionRequested = true;
    this.rest.getExchangeInfo(SYMBOL_NAMES).then(
      (info) => {
        if (this.disposed) return;
        const precision: Record<string, SymbolPrecision> = {};
        for (const { symbol, filters } of info.symbols) {
          const tick = filters.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize;
          const step = filters.find((f) => f.filterType === 'LOT_SIZE')?.stepSize;
          if (tick && step) precision[symbol] = { priceDecimals: decimalsFromStep(tick), quantityDecimals: decimalsFromStep(step) };
        }
        this.store.setState({ precision });
      },
      () => {
        if (this.disposed) return;
        this.precisionTimer = setTimeout(() => {
          this.precisionTimer = null;
          this.loadPrecision(attempt + 1);
        }, backoffDelay(attempt, 2000, 60_000));
      },
    );
  }
}

let source: MarketDataSource | null = null;

/** The app-wide market data source; the Binance engine is created on first use. */
export function getMarketData(): MarketDataSource {
  if (!source) {
    const store = useMarketDataStore;
    const stream = new BinanceStreamClient({
      onStatus: (connection) => {
        const current = store.getState().connection;
        const unchanged =
          current.status === connection.status &&
          current.host === connection.host &&
          current.streamCount === connection.streamCount &&
          current.attempt === connection.attempt;
        if (!unchanged) store.setState({ connection });
      },
    });
    source = new MarketDataEngine({ rest: new BinanceRestClient(), stream, store });
  }
  return source;
}

/** Replaces the market data source (used by tests to avoid real network access). */
export function setMarketData(replacement: MarketDataSource | null): void {
  source = replacement;
}
