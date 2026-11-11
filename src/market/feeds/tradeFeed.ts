import { AGG_TRADES_HISTORY_LIMIT, streams } from '../binance/config';
import { AggTradeEventSchema, type AggTradeRest } from '../binance/schemas';
import type { ConnectionEvent } from '../binance/streamClient';
import type { FeedStatus, Trade } from '../types';
import { retryDelay } from './errors';
import type { Feed, FeedContext, FeedSnapshot } from './types';

/** Maximum trades retained per symbol. */
export const MAX_TRADES = 200;

function toTrade(t: Pick<AggTradeRest, 'a' | 'p' | 'q' | 'T' | 'm'>): Trade {
  // m = "buyer is the maker", so the aggressor (taker) was the seller.
  return { id: t.a, time: t.T, price: t.p, quantity: t.q, side: t.m ? 'sell' : 'buy' };
}

/**
 * Recent aggregate trades for one symbol: `<symbol>@aggTrade` plus `/api/v3/aggTrades` to fill
 * the tape on start and after a reconnect. Deduplicated by aggregate trade id, newest first,
 * bounded to MAX_TRADES.
 */
export class TradeFeed implements Feed {
  readonly collection = 'tradeTapes' as const;
  readonly symbol: string;
  private readonly ctx: FeedContext;
  private trades: Trade[] = [];
  /** In-order stream trades (oldest first) not yet merged into `trades`. */
  private pending: Trade[] = [];
  /** Highest aggregate trade id seen. */
  private newestId = -1;
  private status: FeedStatus = 'loading';
  private updatedAt: number | null = null;
  private unsubscribe: (() => void) | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private generation = 0;
  private stopped = false;

  constructor(symbol: string, ctx: FeedContext) {
    this.symbol = symbol;
    this.ctx = ctx;
  }

  start(): void {
    this.unsubscribe = this.ctx.stream.subscribe(streams.aggTrade(this.symbol), this.handleMessage);
    this.loadHistory();
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
  }

  onConnectionEvent(event: ConnectionEvent): void {
    if (event === 'lost') {
      // A history response or retry from before the drop must not mark the tape live again.
      this.cancelHistory();
      this.status = 'stale';
      this.ctx.markDirty();
    } else if (event === 'reopen') {
      this.loadHistory(); // backfill trades missed while disconnected
    }
  }

  snapshot(): FeedSnapshot {
    this.flushPending();
    return { collection: 'tradeTapes', value: { status: this.status, trades: this.trades, updatedAt: this.updatedAt } };
  }

  /** Moves queued in-order trades to the front of the (bounded) list. */
  private flushPending(): void {
    if (this.pending.length === 0) return;
    const newest = this.pending.slice(-MAX_TRADES).reverse();
    this.pending = [];
    this.trades = newest.length >= MAX_TRADES ? newest : newest.concat(this.trades.slice(0, MAX_TRADES - newest.length));
  }

  private readonly handleMessage = (raw: unknown): void => {
    const parsed = AggTradeEventSchema.safeParse(raw);
    if (!parsed.success || parsed.data.s !== this.symbol) return;
    this.updatedAt = Date.now();
    this.ctx.observeEventTime(parsed.data.E);
    const trade = toTrade(parsed.data);
    if (trade.id > this.newestId) {
      // Common case: the stream delivers trades in id order. Queue it; merged once per publish.
      this.newestId = trade.id;
      this.pending.push(trade);
      if (this.pending.length > 2 * MAX_TRADES) this.pending = this.pending.slice(-MAX_TRADES);
      this.ctx.markDirty();
    } else {
      this.merge([trade]);
    }
    if (this.status === 'stale' || this.status === 'error') this.status = 'live';
  };

  private cancelHistory(): void {
    this.generation++;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private loadHistory(): void {
    this.cancelHistory();
    const generation = this.generation;
    this.ctx.rest.getAggTrades(this.symbol, AGG_TRADES_HISTORY_LIMIT).then(
      (history) => {
        if (this.stopped || generation !== this.generation) return;
        this.attempt = 0;
        this.status = 'live';
        this.updatedAt ??= Date.now();
        this.merge(history.map(toTrade));
        this.ctx.markDirty();
      },
      (error: unknown) => {
        if (this.stopped || generation !== this.generation) return;
        if (this.trades.length === 0) this.status = 'error';
        this.retryTimer = setTimeout(() => {
          this.loadHistory();
        }, retryDelay(error, this.attempt++));
        this.ctx.markDirty();
      },
    );
  }

  private merge(incoming: Trade[]): void {
    this.flushPending();
    const byId = new Map(this.trades.map((t) => [t.id, t]));
    let changed = false;
    for (const trade of incoming) {
      if (!byId.has(trade.id)) {
        byId.set(trade.id, trade);
        changed = true;
      }
    }
    if (!changed) return;
    this.trades = [...byId.values()].sort((a, b) => b.id - a.id).slice(0, MAX_TRADES);
    this.newestId = Math.max(this.newestId, this.trades[0]?.id ?? -1);
    this.ctx.markDirty();
  }
}
