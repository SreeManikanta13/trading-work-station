import type { MarketRestApi } from '../binance/restClient';
import { streams } from '../binance/config';
import { TickerEventSchema } from '../binance/schemas';
import type { Ticker } from '../types';
import type { Feed, FeedContext, FeedSnapshot } from './types';

/**
 * Batches initial 24h ticker requests made in the same moment into one REST call
 * (`/api/v3/ticker/24hr?symbols=[…]`, weight 2 for up to 20 symbols).
 */
export class TickerSnapshotLoader {
  private readonly rest: MarketRestApi;
  private pending = new Map<string, ((ticker: Ticker | null) => void)[]>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(rest: MarketRestApi) {
    this.rest = rest;
  }

  /** Cancels the pending batch (no request is sent) and resolves its waiters with null. */
  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pending.forEach((waiters) => {
      waiters.forEach((resolve) => {
        resolve(null);
      });
    });
    this.pending.clear();
  }

  load(symbol: string): Promise<Ticker | null> {
    if (this.disposed) return Promise.resolve(null);
    return new Promise((resolve) => {
      const waiting = this.pending.get(symbol) ?? [];
      waiting.push(resolve);
      this.pending.set(symbol, waiting);
      this.timer ??= setTimeout(() => {
        this.flush();
      }, 50);
    });
  }

  private flush(): void {
    this.timer = null;
    const batch = this.pending;
    this.pending = new Map();
    const symbols = [...batch.keys()];
    for (let i = 0; i < symbols.length; i += 20) {
      const chunk = symbols.slice(i, i + 20);
      const resolveAll = (bySymbol: Map<string, Ticker>) => {
        chunk.forEach((symbol) => batch.get(symbol)?.forEach((resolve) => {
          resolve(bySymbol.get(symbol) ?? null);
        }));
      };
      this.rest.getTickers24h(chunk).then(
        (tickers) => {
          resolveAll(
            new Map(
              tickers.map((t) => [
                t.symbol,
                {
                  symbol: t.symbol,
                  lastPrice: t.lastPrice,
                  changePercent: t.priceChangePercent,
                  quoteVolume: t.quoteVolume,
                  highPrice: t.highPrice,
                  lowPrice: t.lowPrice,
                  time: t.closeTime,
                  receivedAt: Date.now(),
                },
              ]),
            ),
          );
        },
        // The stream delivers a full ticker every second, so a failed snapshot is not retried.
        () => {
          resolveAll(new Map());
        },
      );
    }
  }
}

/** 24h rolling-window ticker for one symbol from `<symbol>@ticker`, seeded by a REST snapshot. */
export class TickerFeed implements Feed {
  readonly collection = 'tickers' as const;
  readonly symbol: string;
  private readonly ctx: FeedContext;
  private readonly loader: TickerSnapshotLoader;
  private ticker: Ticker | null = null;
  private unsubscribe: (() => void) | null = null;
  private stopped = false;

  constructor(symbol: string, ctx: FeedContext, loader: TickerSnapshotLoader) {
    this.symbol = symbol;
    this.ctx = ctx;
    this.loader = loader;
  }

  start(): void {
    this.unsubscribe = this.ctx.stream.subscribe(streams.ticker(this.symbol), this.handleMessage);
    void this.loader.load(this.symbol).then((ticker) => {
      if (this.stopped || !ticker) return;
      this.update(ticker);
    });
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
  }

  onConnectionEvent(): void {
    // Nothing to resynchronise: every ticker event is a complete snapshot.
  }

  snapshot(): FeedSnapshot {
    return { collection: 'tickers', value: this.ticker };
  }

  private readonly handleMessage = (raw: unknown): void => {
    const parsed = TickerEventSchema.safeParse(raw);
    if (!parsed.success || parsed.data.s !== this.symbol) return;
    const e = parsed.data;
    this.ctx.observeEventTime(e.E);
    this.update({
      symbol: e.s,
      lastPrice: e.c,
      changePercent: e.P,
      quoteVolume: e.q,
      highPrice: e.h,
      lowPrice: e.l,
      time: e.E,
      receivedAt: Date.now(),
    });
  };

  /** Keeps whichever ticker is newer (a slow REST response must not overwrite stream data). */
  private update(ticker: Ticker): void {
    if (this.ticker && ticker.time < this.ticker.time) return;
    this.ticker = ticker;
    this.ctx.markDirty();
  }
}
