import { KLINE_HISTORY_LIMIT, KLINE_INTERVAL, streams } from '../binance/config';
import { KlineEventSchema, type KlineRest } from '../binance/schemas';
import type { ConnectionEvent } from '../binance/streamClient';
import type { Candle, FeedStatus } from '../types';
import { retryDelay } from './errors';
import type { Feed, FeedContext, FeedSnapshot } from './types';

/** Maximum candles retained per symbol. */
export const MAX_CANDLES = 1000;

function fromRest(k: KlineRest): Candle {
  return { time: k[0] / 1000, open: Number(k[1]), high: Number(k[2]), low: Number(k[3]), close: Number(k[4]), volume: Number(k[5]) };
}

/**
 * One-minute candles for one symbol: `/api/v3/klines` history plus live updates of the forming
 * candle from `<symbol>@kline_1m`. History is reloaded after a reconnect to fill any gap.
 */
export class KlineFeed implements Feed {
  readonly collection = 'candles' as const;
  readonly symbol: string;
  private readonly ctx: FeedContext;
  private candles: Candle[] = [];
  private historyVersion = 0;
  private historyLoaded = false;
  /** Stream updates received while a history request is in flight, keyed by open time. */
  private early = new Map<number, Candle>();
  private loadingHistory = false;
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
    this.unsubscribe = this.ctx.stream.subscribe(streams.kline(this.symbol), this.handleMessage);
    this.loadHistory();
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
  }

  onConnectionEvent(event: ConnectionEvent): void {
    if (event === 'lost') {
      // A history response or retry from before the drop must not mark the chart live again.
      this.cancelHistory();
      this.applyEarly();
      this.status = 'stale';
      this.ctx.markDirty();
    } else if (event === 'reopen') {
      this.loadHistory();
    }
  }

  snapshot(): FeedSnapshot {
    return {
      collection: 'candles',
      value: { status: this.status, candles: this.candles, historyVersion: this.historyVersion, updatedAt: this.updatedAt },
    };
  }

  private readonly handleMessage = (raw: unknown): void => {
    const parsed = KlineEventSchema.safeParse(raw);
    if (!parsed.success || parsed.data.s !== this.symbol || parsed.data.k.i !== KLINE_INTERVAL) return;
    this.ctx.observeEventTime(parsed.data.E);
    const k = parsed.data.k;
    const candle: Candle = {
      time: k.t / 1000,
      open: Number(k.o),
      high: Number(k.h),
      low: Number(k.l),
      close: Number(k.c),
      volume: Number(k.v),
    };
    this.updatedAt = Date.now();
    // Hold live updates while (re)loading history; they are newer than the REST response.
    if (!this.historyLoaded || this.loadingHistory) {
      this.early.set(candle.time, candle);
      // Bounded even if history keeps failing to load (one entry per minute).
      if (this.early.size > MAX_CANDLES) this.early.delete(Math.min(...this.early.keys()));
      return;
    }
    if (this.status === 'stale') this.status = 'live';
    this.upsert(candle);
  };

  private cancelHistory(): void {
    this.generation++;
    this.loadingHistory = false;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** Applies held live updates on top of the current candles (only once history exists). */
  private applyEarly(): void {
    if (!this.historyLoaded) return;
    for (const candle of [...this.early.values()].sort((a, b) => a.time - b.time)) this.upsert(candle);
    this.early.clear();
  }

  private loadHistory(): void {
    this.cancelHistory();
    this.loadingHistory = true;
    const generation = this.generation;
    this.ctx.rest.getKlines(this.symbol, KLINE_INTERVAL, KLINE_HISTORY_LIMIT).then(
      (history) => {
        if (this.stopped || generation !== this.generation) return;
        this.candles = history.map(fromRest).sort((a, b) => a.time - b.time);
        this.historyLoaded = true;
        this.loadingHistory = false;
        this.historyVersion++;
        this.attempt = 0;
        this.status = 'live';
        this.updatedAt ??= Date.now();
        this.applyEarly();
        this.ctx.markDirty();
      },
      (error: unknown) => {
        if (this.stopped || generation !== this.generation) return;
        this.loadingHistory = false;
        this.applyEarly(); // keep live updates received during the failed attempt
        if (!this.historyLoaded) this.status = 'error';
        this.retryTimer = setTimeout(() => {
          this.loadHistory();
        }, retryDelay(error, this.attempt++));
        this.ctx.markDirty();
      },
    );
  }

  /** Replaces the candle with the same open time, or appends a newer one. */
  private upsert(candle: Candle): void {
    const last = this.candles[this.candles.length - 1];
    if (!last || candle.time > last.time) {
      this.candles = [...this.candles, candle].slice(-MAX_CANDLES);
    } else {
      const index = this.candles.findIndex((c) => c.time === candle.time);
      if (index === -1) return; // older than anything we hold
      this.candles = this.candles.map((c, i) => (i === index ? candle : c));
    }
    this.ctx.markDirty();
  }
}
